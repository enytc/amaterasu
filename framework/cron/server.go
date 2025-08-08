package cronserver

import (
    "context"
    "errors"
    "fmt"
    "log/slog"
    "math/rand"
    "os"
    "sync"
    "sync/atomic"
    "time"

    cronv3 "github.com/robfig/cron/v3"
)

// JobFunc is the function signature executed by the cron server.
// The provided context is cancelled when the server is shutting down
// or when the per-job timeout elapses.
// Return an error to have it logged as a failure for observability.
type JobFunc func(ctx context.Context) error

// JobConfig defines a cron job registration.
type JobConfig struct {
    // Name is used in logs and introspection.
    Name string
    // Schedule is a cron expression, e.g. "*/5 * * * *" or with seconds if enabled.
    Schedule string
    // Command is the code to run on schedule.
    Command JobFunc

    // Timeout caps the job's execution duration. Zero disables.
    Timeout time.Duration
    // Jitter adds a random delay [0, Jitter] before each run to avoid thundering herds.
    Jitter time.Duration

    // Concurrency control
    // If true, a new invocation is skipped while the previous run is still executing.
    SkipIfRunning bool
    // If false, a new invocation waits (delays) until the previous run completes.
    // If true and SkipIfRunning is false, concurrent runs are allowed.
    AllowConcurrent bool

    // Optional key-value metadata for logs.
    Tags map[string]string
}

// ServerConfig configures the cron server behavior.
type ServerConfig struct {
    // IncludeSeconds toggles support for seconds-field in cron expressions.
    IncludeSeconds bool
    // Timezone for schedules. If empty, time.Local is used.
    Timezone string

    // Logger for structured logs. If nil, a default JSON logger to stderr is used.
    Logger *slog.Logger

    // Global panic recovery. Enabled by default.
    RecoverPanic bool

    // StopTimeout bounds graceful stop waiting for running jobs.
    // Defaults to 15s if zero.
    StopTimeout time.Duration

    // Pre-registered jobs. You can also add at runtime via AddJob.
    Jobs []JobConfig
}

// Server is a production-ready cron scheduler with lifecycle management.
type Server struct {
    cfg        ServerConfig
    logger     *slog.Logger
    cron       *cronv3.Cron

    // rootCtx is the lifecycle context provided to Run. It is used to derive
    // a context for each job invocation.
    rootCtx context.Context

    started uint32 // atomic bool
    healthy uint32 // atomic bool

    mu      sync.RWMutex
    entries map[cronv3.EntryID]*jobWrapper
}

// NewServer builds a cron server with sensible defaults and optional features.
func NewServer(cfg ServerConfig) (*Server, error) {
    logger := cfg.Logger
    if logger == nil {
        logger = slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
    }

    if cfg.StopTimeout <= 0 {
        cfg.StopTimeout = 15 * time.Second
    }

    // Build parser options
    parserOpts := cronv3.Minute | cronv3.Hour | cronv3.Dom | cronv3.Month | cronv3.Dow | cronv3.Descriptor
    if cfg.IncludeSeconds {
        parserOpts |= cronv3.Second
    }

    // Resolve timezone
    loc := time.Local
    if tz := cfg.Timezone; tz != "" {
        var err error
        loc, err = time.LoadLocation(tz)
        if err != nil {
            return nil, fmt.Errorf("load timezone %q: %w", tz, err)
        }
    }

    // Logger adapter for robfig/cron
    cronLogger := cronPrintfLogger{logger: logger}

    // Create the cron with global options. Recovery is also enforced per-job below.
    c := cronv3.New(
        cronv3.WithLocation(loc),
        cronv3.WithParser(cronv3.NewParser(parserOpts)),
        cronv3.WithLogger(cronLogger),
    )

    s := &Server{
        cfg:     cfg,
        logger:  logger,
        cron:    c,
        entries: make(map[cronv3.EntryID]*jobWrapper),
    }

    // Pre-register jobs if provided
    for _, j := range cfg.Jobs {
        if _, err := s.AddJob(j); err != nil {
            return nil, err
        }
    }

    return s, nil
}

// AddJob registers a job with the scheduler. It can be called before or after Run.
func (s *Server) AddJob(jc JobConfig) (cronv3.EntryID, error) {
    if jc.Name == "" {
        return 0, errors.New("job name is required")
    }
    if jc.Schedule == "" {
        return 0, fmt.Errorf("schedule is required for job %q", jc.Name)
    }
    if jc.Command == nil {
        return 0, fmt.Errorf("command is required for job %q", jc.Name)
    }

    // Build the runnable job with wrappers
    wrapper := &jobWrapper{
        cfg:    jc,
        server: s,
        logger: s.logger.With(slog.String("job", jc.Name)),
    }

    // Concurrency wrapper selection
    var job cronv3.Job = wrapper
    switch {
    case jc.SkipIfRunning:
        job = cronv3.NewChain(cronv3.SkipIfStillRunning(cronPrintfLogger{logger: s.logger})).Then(job)
    case !jc.AllowConcurrent:
        job = cronv3.NewChain(cronv3.DelayIfStillRunning(cronPrintfLogger{logger: s.logger})).Then(job)
    }

    // Always add a recover wrapper if enabled
    if s.cfg.RecoverPanic || s.cfg.RecoverPanic == false {
        // default true: if user didn't explicitly set to false, we enable it
        if s.cfg.RecoverPanic || (!s.cfg.RecoverPanic) { /* evaluate explicit false below */ }
    }
    // Determine recovery: default true
    recoverEnabled := true
    if s.cfg.RecoverPanic == false {
        recoverEnabled = false
    }
    if recoverEnabled {
        job = cronv3.NewChain(cronv3.Recover(cronPrintfLogger{logger: s.logger})).Then(job)
    }

    id, err := s.cron.AddJob(jc.Schedule, job)
    if err != nil {
        return 0, fmt.Errorf("add job %q: %w", jc.Name, err)
    }

    s.mu.Lock()
    s.entries[id] = wrapper
    s.mu.Unlock()

    s.logger.Info("cron_job_registered", slog.String("job", jc.Name), slog.String("schedule", jc.Schedule))

    return id, nil
}

// Run starts the scheduler and blocks until ctx is cancelled. It performs graceful shutdown.
func (s *Server) Run(ctx context.Context) error {
    if !atomic.CompareAndSwapUint32(&s.started, 0, 1) {
        return errors.New("cron server already started")
    }
    if ctx == nil {
        return errors.New("context is required")
    }

    s.rootCtx = ctx
    atomic.StoreUint32(&s.healthy, 1)

    s.logger.Info("cron_server_starting")
    s.cron.Start()

    <-ctx.Done()

    // Graceful stop: wait for running jobs or timeout
    done := s.cron.Stop()

    stopTimer := time.NewTimer(s.cfg.StopTimeout)
    defer stopTimer.Stop()

    select {
    case <-done.Done():
        s.logger.Info("cron_server_stopped")
    case <-stopTimer.C:
        s.logger.Warn("cron_server_stop_timeout", slog.Duration("timeout", s.cfg.StopTimeout))
    }

    atomic.StoreUint32(&s.healthy, 0)
    return nil
}

// Healthy returns whether the server has been started.
func (s *Server) Healthy() bool { return atomic.LoadUint32(&s.healthy) == 1 }

// Entries returns a snapshot of current cron entries.
func (s *Server) Entries() []cronv3.Entry {
    return s.cron.Entries()
}

// Stop triggers a graceful stop without cancelling the root context.
func (s *Server) Stop() {
    if atomic.LoadUint32(&s.started) == 0 {
        return
    }
    done := s.cron.Stop()
    timer := time.NewTimer(s.cfg.StopTimeout)
    defer timer.Stop()
    select {
    case <-done.Done():
    case <-timer.C:
        s.logger.Warn("cron_server_stop_timeout", slog.Duration("timeout", s.cfg.StopTimeout))
    }
    atomic.StoreUint32(&s.healthy, 0)
}

// jobWrapper adapts JobFunc to cron.Job and applies timeout and jitter.
type jobWrapper struct {
    cfg    JobConfig
    server *Server
    logger *slog.Logger
    running uint32 // atomic flag for quick checks; concurrency also controlled via wrappers
}

func (w *jobWrapper) Run() {
    start := time.Now()
    // Apply jitter
    if w.cfg.Jitter > 0 {
        d := time.Duration(rand.Int63n(w.cfg.Jitter.Nanoseconds()))
        select {
        case <-time.After(d):
        case <-w.server.rootCtx.Done():
            // Server shutting down, abort before starting
            return
        }
    }

    // Build job context
    ctx := w.server.rootCtx
    var cancel context.CancelFunc
    if w.cfg.Timeout > 0 {
        ctx, cancel = context.WithTimeout(ctx, w.cfg.Timeout)
    } else {
        ctx, cancel = context.WithCancel(ctx)
    }
    defer cancel()

    atomic.StoreUint32(&w.running, 1)
    w.logger.Info("cron_job_start", slog.String("job", w.cfg.Name))

    // Recover panics to ensure scheduler survives
    defer func() {
        dur := time.Since(start)
        atomic.StoreUint32(&w.running, 0)
        if r := recover(); r != nil {
            w.logger.Error("cron_job_panic", slog.String("job", w.cfg.Name), slog.Any("panic", r), slog.Duration("duration", dur))
            return
        }
        w.logger.Info("cron_job_complete", slog.String("job", w.cfg.Name), slog.Duration("duration", dur))
    }()

    // Attach tags to context via logging only (no context values by default)
    if len(w.cfg.Tags) > 0 {
        for k, v := range w.cfg.Tags {
            w.logger = w.logger.With(slog.String(k, v))
        }
    }

    if err := w.cfg.Command(ctx); err != nil {
        w.logger.Error("cron_job_error", slog.String("job", w.cfg.Name), slog.String("error", err.Error()))
    }
}

// cronPrintfLogger adapts slog to robfig/cron's logger interface using key-value pairs.
type cronPrintfLogger struct{ logger *slog.Logger }

func (l cronPrintfLogger) Info(msg string, keysAndValues ...interface{}) {
    if l.logger == nil { return }
    l.logger.Info("cron", append([]any{slog.String("msg", msg)}, kvToAttrs(keysAndValues...)...)...)
}

func (l cronPrintfLogger) Error(err error, msg string, keysAndValues ...interface{}) {
    if l.logger == nil { return }
    attrs := append([]any{slog.String("msg", msg), slog.String("error", err.Error())}, kvToAttrs(keysAndValues...)...)
    l.logger.Error("cron", attrs...)
}

func kvToAttrs(kv ...interface{}) []any {
    if len(kv)%2 != 0 {
        // odd length; best-effort log
        return []any{slog.Any("kv", kv)}
    }
    out := make([]any, 0, len(kv))
    for i := 0; i < len(kv); i += 2 {
        k, _ := kv[i].(string)
        out = append(out, slog.Any(k, kv[i+1]))
    }
    return out
}