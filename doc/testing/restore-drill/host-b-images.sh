#!/bin/sh
# Provision images on drill host B as a replacement host would: pull the app
# image and its compile image from ghcr.io, tag the compile-image alias as
# deploy.py does. mongo/redis/glauth are loaded from this host cache.
IMG=ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003
D="docker exec wf-d114-b-dind docker"
s=$(date +%s)
$D pull -q "$IMG" || { echo "app pull failed"; exit 1; }
echo "app image pulled: $(( $(date +%s) - s ))s"
base=$($D image inspect -f "{{index .Config.Labels \"org.iitmandi.compile-image\"}}" "$IMG")
echo "compile image label: $base"
$D pull -q "$base" && $D tag "$base" iitmandi/texlive-pi:2026.1
echo "app + compile image pulled and tagged: $(( $(date +%s) - s ))s"
s2=$(date +%s)
docker save mongo:8.0 redis:7.4-alpine glauth/glauth:v2.5.4 | docker exec -i wf-d114-b-dind docker load | tail -3
echo "mongo/redis/glauth loaded: $(( $(date +%s) - s2 ))s"
$D images --format "{{.Repository}}:{{.Tag}} {{.Size}}"
echo "total image provisioning: $(( $(date +%s) - s ))s"
