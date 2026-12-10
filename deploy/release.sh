#!/bin/sh
# 운영(tupd.site) 배포 — 지금 소스로 이미지를 빌드하고 운영 컨테이너를 그 이미지로 다시 띄운다.
#   sh deploy/release.sh
# 자동 배포(deploy/deploy.sh — main push · CI 성공 뒤 서버 cron)가 부른다. 손으로 불러도 같다.
# 빌드가 실패하면 운영은 그대로다(갈아 끼우기는 promote.sh가 빌드 뒤에 한다).
# ⚠️ 운영 컨테이너를 다시 만들므로 그 순간 열린 방이 모두 사라진다.
set -e
cd "$(dirname "$0")/.."
# 이 소스의 커밋을 이미지에 적는다 — https://tupd.site/version 이 돌려준다
docker build -f Dockerfile.nginx -t card-battle-nginx:next \
  --build-arg GIT_COMMIT="${GIT_COMMIT:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}" .
sh deploy/promote.sh next
