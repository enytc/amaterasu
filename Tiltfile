docker_build('amaterasu-image', '.',
  dockerfile = "./.devcontainer/Dockerfile",
  build_args={'NODE_ENV': 'development'},
  live_update=[
    fall_back_on(['./package.json', './bun.lock']),
    sync('./config', '/usr/src/app/config'),
    sync('./gateways', '/usr/src/app/gateways'),
    sync('./domains', '/usr/src/app/domains'),
    sync('./shared', '/usr/src/app/shared'),
    sync('./emails', '/usr/src/app/emails'),
    sync('./framework', '/usr/src/app/framework'),
    sync('./tsconfig.json', '/usr/src/app/tsconfig.json'),
    sync('./index.ts', '/usr/src/app/index.ts'),
    run("npm run aggregate:locales"),
    run("echo 'You ran a live_update!'")
  ]
)

trigger_mode(TRIGGER_MODE_MANUAL)

####
#
# UI Buttons
#
####

load('ext://uibutton', 'cmd_button', 'text_input', 'bool_input', 'location')

####
#
# Global
#
####

load('ext://configmap', 'configmap_create')
configmap_create('amaterasu', from_env_file='.env.development')

load('ext://secret', 'secret_create_generic')
secret_create_generic('amaterasu-apns', from_file='auth_key.p8=./auth_key_development.p8')

####
#
# Dependencies
#
####

k8s_yaml('.deployments/cockroachdb.yml')
k8s_resource('cockroachdb', port_forwards=[26257, 8081], labels=['dependencies'])

k8s_yaml('.deployments/dragonfly.yml')
k8s_resource('dragonfly', port_forwards=6379, labels=['dependencies'])

k8s_yaml('.deployments/redpanda.yml')
k8s_resource('redpanda', port_forwards=19092, labels=['dependencies'])

k8s_yaml('.deployments/redpanda-console.yml')
k8s_resource('redpanda-console', port_forwards=8080, labels=['dependencies'], resource_deps=['redpanda'])

k8s_yaml('.deployments/jobs/archive-cm-events-job.yml')
k8s_resource('archive-cm-events-job', labels=['cronjobs'], resource_deps=["dragonfly", "redpanda"])

k8s_yaml('.deployments/consumers/communications-email-csm.yml')
k8s_resource('communications-email-csm', labels=['consumers'], resource_deps=["dragonfly", "redpanda"])

k8s_yaml('.deployments/gateways/webhooks-gw.yml')
k8s_resource('webhooks-gw', port_forwards=8881, labels=['gateways'], resource_deps=["dragonfly", "redpanda"])

k8s_yaml('.deployments/gateways/graphql-gw.yml')
k8s_resource('graphql-gw', port_forwards=8882, labels=['gateways'], resource_deps=["dragonfly", "redpanda"])
