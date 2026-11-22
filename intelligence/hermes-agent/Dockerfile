# Official NousResearch Hermes Agent stable v0.23.3 image, pinned to its multi-arch manifest.
FROM nousresearch/hermes-agent:v0.23.3@sha256:3e9fe4c6ef36490f43aa0d0d80f9df64e9c92a576eee3042f1a97c8813c05355

# Preserve the upstream entrypoint dispatcher and s6 startup sequence. The
# dispatcher runs /init as PID 1 in this container; our config hook runs before
# the gateway service starts.
USER root
COPY intelligence/hermes-agent/start.sh /etc/cont-init.d/90-mudaala-config
RUN chmod 0555 /etc/cont-init.d/90-mudaala-config
