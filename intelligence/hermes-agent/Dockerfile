# Pinned official NousResearch multi-architecture image digest.
# The Docker Hub digest is the immutable v0.23.3 build published 2026-11-22.
FROM nousresearch/hermes-agent:canary.20261122T064429Z-v0.23.3@sha256:e9a7c578533864e1f3b82a22da54d45d04ccf3821684d6b043799cd2e98bee6f
COPY intelligence/hermes-agent/start.sh /opt/mudaala/start.sh
RUN chmod 0555 /opt/mudaala/start.sh
ENTRYPOINT ["/opt/mudaala/start.sh"]
