# Official NousResearch Hermes Agent image pinned to the v0.23.3 multi-arch manifest.
FROM nousresearch/hermes-agent:canary.20261122T064429Z-v0.23.3@sha256:e9a7c578533864e1f3b82a22da54d45d04ccf3821684d6b043799cd2e98bee6f

# Keep the upstream /init entrypoint and its s6 supervision tree. The config
# hook runs before the gateway service starts.
USER root
COPY intelligence/hermes-agent/start.sh /etc/cont-init.d/90-mudaala-config
RUN chmod 0555 /etc/cont-init.d/90-mudaala-config
