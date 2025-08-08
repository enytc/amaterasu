package grpcserver

import (
    "context"
    "crypto/tls"
    "crypto/x509"
    "errors"
    "fmt"
    "net"
    "net/http"
    "os"
    "strings"
    "time"

    "golang.org/x/net/http2"
    "golang.org/x/net/http2/h2c"
    "golang.org/x/sync/errgroup"
    "log/slog"

    "google.golang.org/grpc"
    "google.golang.org/grpc/codes"
    "google.golang.org/grpc/credentials"
    "google.golang.org/grpc/credentials/insecure"
    "google.golang.org/grpc/health"
    healthpb "google.golang.org/grpc/health/grpc_health_v1"
    "google.golang.org/grpc/keepalive"
    "google.golang.org/grpc/metadata"
    "google.golang.org/grpc/peer"
    "google.golang.org/grpc/reflection"
    "google.golang.org/grpc/status"
)

// Example .proto for reference (not compiled here):
//
// syntax = "proto3";
// package example.v1;
// option go_package = "example.com/yourapp/gen/example/v1;examplev1";
//
// message HelloRequest { string name = 1; }
// message HelloReply { string message = 1; }
//
// service Greeter {
//   rpc SayHello (HelloRequest) returns (HelloReply) {}
// }
//
// To generate Go code:
//   protoc -I . --go_out=. --go-grpc_out=. path/to/your.proto

// ServerConfig encapsulates configuration for the gRPC server.
// Sensible defaults are applied by NewServer when zero values are provided.
//
// Production features:
// - TLS (optional) with optional mTLS via ClientCAFile
// - Health check service
// - Server reflection (optional)
// - Structured logging via slog
// - Unary and stream interceptors: logging, recovery, timeout enforcement
// - Keepalive tuning
// - Max message sizes
// - Graceful shutdown
// - Optional h2c (HTTP/2 over cleartext) for environments with terminating proxies
//
// Note: Register your services via RegisterFunc.
//
// Example usage:
//   srv, err := grpcserver.NewServer(grpcserver.ServerConfig{ Address: ":8080" })
//   if err != nil { panic(err) }
//   // register services using srv.Register(func(*grpc.Server){ ... }) or via cfg.RegisterFunc at construction time
//   ctx, cancel := context.WithCancel(context.Background())
//   defer cancel()
//   if err := srv.Run(ctx); err != nil { panic(err) }
//   // cancel ctx or send SIGTERM to stop gracefully

type ServerConfig struct {
    // Address to listen on, e.g. ":8080" or "127.0.0.1:50051"
    Address string

    // EnableTLS toggles TLS. If true, CertFile and KeyFile must be provided.
    EnableTLS bool
    CertFile  string
    KeyFile   string

    // ClientCAFile enables mTLS when provided (PEM-encoded CA cert bundle).
    ClientCAFile string

    // EnableH2C enables HTTP/2 over cleartext (useful behind TLS-terminating proxies).
    // Mutually exclusive with EnableTLS.
    EnableH2C bool

    // EnableReflection registers gRPC reflection service.
    EnableReflection bool

    // EnableHealth registers gRPC health service.
    EnableHealth bool

    // Max message sizes (bytes). If zero, defaults are applied.
    MaxRecvMsgSize int
    MaxSendMsgSize int

    // Keepalive tuning. Zero values imply sensible defaults.
    KAEnforcementPolicy keepalive.EnforcementPolicy
    KAParams            keepalive.ServerParameters

    // Global request timeout enforced by interceptor. Zero disables.
    // If the incoming context already has a deadline, the smaller is used.
    GlobalTimeout time.Duration

    // Additional interceptors appended after built-ins (logging, recovery, timeout).
    UnaryInterceptors  []grpc.UnaryServerInterceptor
    StreamInterceptors []grpc.StreamServerInterceptor

    // Logger (slog). If nil, a default logger to stderr is used.
    Logger *slog.Logger

    // RegisterFunc is called to register all application services.
    RegisterFunc func(s *grpc.Server)
}

// Server wraps a configured gRPC server and its lifecycle.
type Server struct {
    cfg          ServerConfig
    logger       *slog.Logger
    grpcServer   *grpc.Server
    healthServer *health.Server
    listener     net.Listener
}

// NewServer builds a gRPC server using the provided config.
func NewServer(cfg ServerConfig) (*Server, error) {
    if cfg.Address == "" {
        cfg.Address = ":50051"
    }
    if cfg.EnableTLS && cfg.EnableH2C {
        return nil, errors.New("EnableTLS and EnableH2C are mutually exclusive")
    }

    logger := cfg.Logger
    if logger == nil {
        logger = slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
    }

    // Interceptors: logging, recovery, timeout + user-provided
    unaryInterceptors := []grpc.UnaryServerInterceptor{
        unaryLoggingInterceptor(logger),
        unaryRecoveryInterceptor(logger),
        unaryTimeoutInterceptor(cfg.GlobalTimeout, logger),
    }
    if len(cfg.UnaryInterceptors) > 0 {
        unaryInterceptors = append(unaryInterceptors, cfg.UnaryInterceptors...)
    }

    streamInterceptors := []grpc.StreamServerInterceptor{
        streamLoggingInterceptor(logger),
        streamRecoveryInterceptor(logger),
        streamTimeoutInterceptor(cfg.GlobalTimeout, logger),
    }
    if len(cfg.StreamInterceptors) > 0 {
        streamInterceptors = append(streamInterceptors, cfg.StreamInterceptors...)
    }

    serverOpts := []grpc.ServerOption{
        grpc.ChainUnaryInterceptor(unaryInterceptors...),
        grpc.ChainStreamInterceptor(streamInterceptors...),
    }

    if cfg.MaxRecvMsgSize > 0 {
        serverOpts = append(serverOpts, grpc.MaxRecvMsgSize(cfg.MaxRecvMsgSize))
    }
    if cfg.MaxSendMsgSize > 0 {
        serverOpts = append(serverOpts, grpc.MaxSendMsgSize(cfg.MaxSendMsgSize))
    }

    // Keepalive: set safe defaults if not provided
    if cfg.KAEnforcementPolicy.MinTime == 0 {
        cfg.KAEnforcementPolicy = keepalive.EnforcementPolicy{
            MinTime:             5 * time.Minute,
            PermitWithoutStream: true,
        }
    }
    if cfg.KAParams.Time == 0 {
        cfg.KAParams = keepalive.ServerParameters{
            MaxConnectionAge:      0,
            MaxConnectionAgeGrace: 0,
            Time:                  2 * time.Hour,
            Timeout:               20 * time.Second,
        }
    }
    serverOpts = append(serverOpts,
        grpc.KeepaliveEnforcementPolicy(cfg.KAEnforcementPolicy),
        grpc.KeepaliveParams(cfg.KAParams),
    )

    // TLS / Credentials
    var creds credentials.TransportCredentials
    if cfg.EnableTLS {
        tlsConfig, err := buildTLSConfig(cfg.CertFile, cfg.KeyFile, cfg.ClientCAFile)
        if err != nil {
            return nil, fmt.Errorf("build TLS config: %w", err)
        }
        creds = credentials.NewTLS(tlsConfig)
        serverOpts = append(serverOpts, grpc.Creds(creds))
    } else {
        // For h2c, we still need to allow insecure creds for grpc clients in tests.
        creds = insecure.NewCredentials()
        _ = creds // satisfy linter if unused
    }

    grpcSrv := grpc.NewServer(serverOpts...)

    var healthSrv *health.Server
    if cfg.EnableHealth {
        healthSrv = health.NewServer()
        healthpb.RegisterHealthServer(grpcSrv, healthSrv)
        healthSrv.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
    }

    if cfg.EnableReflection {
        reflection.Register(grpcSrv)
    }

    if cfg.RegisterFunc != nil {
        cfg.RegisterFunc(grpcSrv)
    }

    // Listener will be created in Run

    return &Server{
        cfg:          cfg,
        logger:       logger,
        grpcServer:   grpcSrv,
        healthServer: healthSrv,
    }, nil
}

// Register allows registering services after NewServer when using functional style.
func (s *Server) Register(register func(s *grpc.Server)) {
    if register != nil && s != nil && s.grpcServer != nil {
        register(s.grpcServer)
    }
}

// Run starts serving and blocks until context is done or an error occurs.
// It performs graceful shutdown with a default 15s timeout when the context is cancelled.
func (s *Server) Run(ctx context.Context) error {
    if s == nil || s.grpcServer == nil {
        return errors.New("server not initialized")
    }

    // Create listener
    ln, err := net.Listen("tcp", s.cfg.Address)
    if err != nil {
        return fmt.Errorf("listen %s: %w", s.cfg.Address, err)
    }
    s.listener = ln

    g, gctx := errgroup.WithContext(ctx)

    if s.cfg.EnableH2C && !s.cfg.EnableTLS {
        s.logger.Info("starting gRPC server with h2c (cleartext HTTP/2)", slog.String("addr", s.cfg.Address))
        // Build an h2c-capable HTTP server that forwards gRPC traffic to grpcServer
        baseHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            // Detect gRPC over h2c by Content-Type
            if r.ProtoMajor == 2 && strings.HasPrefix(r.Header.Get("Content-Type"), "application/grpc") {
                s.grpcServer.ServeHTTP(w, r)
                return
            }
            http.NotFound(w, r)
        })
        h2cHandler := h2c.NewHandler(baseHandler, &http2.Server{})
        httpSrv := &http.Server{Handler: h2cHandler}

        g.Go(func() error {
            // Serve using the existing listener
            if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
                return err
            }
            return nil
        })

        // Wait for context cancellation
        <-gctx.Done()
        shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
        defer cancel()
        _ = httpSrv.Shutdown(shutdownCtx)
        s.grpcServer.GracefulStop()
        if s.listener != nil { _ = s.listener.Close() }
        return nil
    }

    s.logger.Info("starting gRPC server", slog.String("addr", s.cfg.Address))
    g.Go(func() error {
        if err := s.grpcServer.Serve(ln); err != nil {
            if errors.Is(err, grpc.ErrServerStopped) || gctx.Err() != nil {
                return nil
            }
            return err
        }
        return nil
    })

    // Wait for context cancellation
    <-gctx.Done()

    // Begin graceful shutdown
    shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
    defer cancel()
    stopped := make(chan struct{})

    go func() {
        s.grpcServer.GracefulStop()
        close(stopped)
    }()

    select {
    case <-stopped:
        s.logger.Info("gRPC server stopped gracefully")
    case <-shutdownCtx.Done():
        s.logger.Warn("gRPC server graceful stop timed out; forcing stop")
        s.grpcServer.Stop()
    }

    if s.listener != nil {
        _ = s.listener.Close()
    }

    return nil
}

// Stop triggers a graceful stop immediately. Safe to call multiple times.
func (s *Server) Stop() {
    if s == nil || s.grpcServer == nil {
        return
    }
    s.grpcServer.GracefulStop()
    if s.listener != nil {
        _ = s.listener.Close()
    }
}

// buildTLSConfig constructs server-side TLS config with optional mTLS.
func buildTLSConfig(certFile, keyFile, clientCAFile string) (*tls.Config, error) {
    if certFile == "" || keyFile == "" {
        return nil, errors.New("certFile and keyFile are required when EnableTLS is true")
    }

    cert, err := tls.LoadX509KeyPair(certFile, keyFile)
    if err != nil {
        return nil, fmt.Errorf("load key pair: %w", err)
    }

    tlsConfig := &tls.Config{
        Certificates: []tls.Certificate{cert},
        MinVersion:   tls.VersionTLS12,
        NextProtos:   []string{"h2"},
    }

    if clientCAFile != "" {
        caCertPEM, err := os.ReadFile(clientCAFile)
        if err != nil {
            return nil, fmt.Errorf("read client CA: %w", err)
        }
        certPool := x509.NewCertPool()
        if ok := certPool.AppendCertsFromPEM(caCertPEM); !ok {
            return nil, errors.New("failed to append client CA certs")
        }
        tlsConfig.ClientCAs = certPool
        tlsConfig.ClientAuth = tls.RequireAndVerifyClientCert
    }

    return tlsConfig, nil
}

// Interceptors

func unaryLoggingInterceptor(logger *slog.Logger) grpc.UnaryServerInterceptor {
    return func(ctx context.Context, req interface{}, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (interface{}, error) {
        start := time.Now()
        p, _ := peer.FromContext(ctx)
        md, _ := metadata.FromIncomingContext(ctx)
        resp, err := handler(ctx, req)
        dur := time.Since(start)
        st := status.Convert(err)
        attrs := []slog.Attr{
            slog.String("method", info.FullMethod),
            slog.String("code", st.Code().String()),
            slog.Duration("duration", dur),
        }
        if p != nil && p.Addr != nil {
            attrs = append(attrs, slog.String("peer", p.Addr.String()))
        }
        if reqSz := approximateSize(req); reqSz > 0 {
            attrs = append(attrs, slog.Int("req_bytes", reqSz))
        }
        if rid := first(md.Get("x-request-id")); rid != "" {
            attrs = append(attrs, slog.String("request_id", rid))
        }
        if err != nil {
            logger.Error("grpc_unary", slog.Group("grpc", attrs...))
        } else {
            logger.Info("grpc_unary", slog.Group("grpc", attrs...))
        }
        return resp, err
    }
}

func streamLoggingInterceptor(logger *slog.Logger) grpc.StreamServerInterceptor {
    return func(srv interface{}, ss grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) error {
        start := time.Now()
        p, _ := peer.FromContext(ss.Context())
        err := handler(srv, ss)
        dur := time.Since(start)
        st := status.Convert(err)
        attrs := []slog.Attr{
            slog.String("method", info.FullMethod),
            slog.String("code", st.Code().String()),
            slog.Duration("duration", dur),
            slog.Bool("is_client_stream", info.IsClientStream),
            slog.Bool("is_server_stream", info.IsServerStream),
        }
        if p != nil && p.Addr != nil {
            attrs = append(attrs, slog.String("peer", p.Addr.String()))
        }
        if err != nil {
            logger.Error("grpc_stream", slog.Group("grpc", attrs...))
        } else {
            logger.Info("grpc_stream", slog.Group("grpc", attrs...))
        }
        return err
    }
}

func unaryRecoveryInterceptor(logger *slog.Logger) grpc.UnaryServerInterceptor {
    return func(ctx context.Context, req interface{}, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (resp interface{}, err error) {
        defer func() {
            if r := recover(); r != nil {
                logger.Error("grpc_unary_panic", slog.String("method", info.FullMethod), slog.Any("panic", r))
                err = status.Error(codes.Internal, "internal server error")
            }
        }()
        return handler(ctx, req)
    }
}

func streamRecoveryInterceptor(logger *slog.Logger) grpc.StreamServerInterceptor {
    return func(srv interface{}, ss grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) (err error) {
        defer func() {
            if r := recover(); r != nil {
                logger.Error("grpc_stream_panic", slog.String("method", info.FullMethod), slog.Any("panic", r))
                err = status.Error(codes.Internal, "internal server error")
            }
        }()
        return handler(srv, ss)
    }
}

func unaryTimeoutInterceptor(globalTimeout time.Duration, logger *slog.Logger) grpc.UnaryServerInterceptor {
    return func(ctx context.Context, req interface{}, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (interface{}, error) {
        // Respect existing deadlines, but cap by globalTimeout if set
        if globalTimeout <= 0 {
            return handler(ctx, req)
        }
        deadline, ok := ctx.Deadline()
        if ok {
            remaining := time.Until(deadline)
            if remaining < globalTimeout {
                return handler(ctx, req)
            }
        }
        ctx, cancel := context.WithTimeout(ctx, globalTimeout)
        defer cancel()
        return handler(ctx, req)
    }
}

func streamTimeoutInterceptor(globalTimeout time.Duration, logger *slog.Logger) grpc.StreamServerInterceptor {
    return func(srv interface{}, ss grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) error {
        if globalTimeout <= 0 {
            return handler(srv, ss)
        }
        ctx := ss.Context()
        deadline, ok := ctx.Deadline()
        if ok {
            remaining := time.Until(deadline)
            if remaining < globalTimeout {
                return handler(srv, ss)
            }
        }
        ctx, cancel := context.WithTimeout(ctx, globalTimeout)
        defer cancel()
        wrapped := &serverStreamWithContext{ServerStream: ss, ctx: ctx}
        return handler(srv, wrapped)
    }
}

// Utilities

type serverStreamWithContext struct {
    grpc.ServerStream
    ctx context.Context
}

func (w *serverStreamWithContext) Context() context.Context { return w.ctx }

func first(vals []string) string {
    if len(vals) == 0 {
        return ""
    }
    return vals[0]
}

// approximateSize tries to estimate request size for logging purposes.
func approximateSize(v interface{}) int {
    type sizer interface{ Size() int }
    if v == nil {
        return 0
    }
    if s, ok := v.(sizer); ok {
        return s.Size()
    }
    return 0
}