#!/bin/sh
# 운영 반영 — 이미지를 다시 빌드하지 않고 태그만 옮겨 운영 컨테이너를 다시 띄운다.
#   sh deploy/promote.sh next        release.sh가 방금 빌드한 card-battle-nginx:next 를 운영으로(release.sh가 부른다)
#   sh deploy/promote.sh pre-acorn2  보관해 둔 태그로 되돌리기(docker images card-battle-nginx)
# 지금 운영 이미지는 card-battle-nginx:prev-<날짜시각>으로 보관하고, prev-*는 최근 3개만 남긴다(자동 배포마다 1.2GB씩 쌓이지 않게).
# 앱 환경변수(예: 탐색 봇 AI_BOT — server/ai/pool.ts)는 서버에만 두는 /home/ch_user/card-battle/app.env에 KEY=값 한 줄씩.
# ⚠️ 운영 컨테이너를 다시 만드므로 그 순간 열린 방이 모두 사라진다.
set -e
cd "$(dirname "$0")/.."
TAG="${1:-next}"
BASE=/home/ch_user/card-battle

docker image inspect "card-battle-nginx:$TAG" >/dev/null
docker network inspect tupd >/dev/null 2>&1 || docker network create tupd

# 운영 nginx 설정 생성기는 호스트 사본을 붙인다 — 이 파일이 없던 옛 이미지로 되돌려도 지금 설정(nginx-extra 등)으로 뜬다
install -m 755 deploy/gen-nginx-conf "$BASE/gen-nginx-conf"
# 같은 서버의 다른 서비스(예: career.tupd.site)가 이 nginx에 얹는 사이트 설정 폴더 — gen-nginx-conf가 include한다
mkdir -p "$BASE/nginx-extra"

if docker image inspect card-battle-nginx:latest >/dev/null 2>&1; then
  docker tag card-battle-nginx:latest "card-battle-nginx:prev-$(date +%Y%m%d-%H%M)"
fi
docker tag "card-battle-nginx:$TAG" card-battle-nginx:latest
# 오래된 prev-* 정리 — 이름이 날짜시각이라 이름순 = 시간순. 같은 이미지를 다른 태그가 붙들고 있으면 태그만 떨어진다
docker image ls card-battle-nginx --format '{{.Tag}}' | grep '^prev-' | sort -r | tail -n +4 \
  | while read -r t; do docker rmi "card-battle-nginx:$t" >/dev/null 2>&1 || true; done

docker rm -f card-battle >/dev/null 2>&1 || true
set -- -d --name card-battle --network tupd \
  -p 80:3000 -p 3000:3000 -p 443:443 \
  -e DOMAIN=tupd.site -e HTTPS_REDIRECT=1 \
  -v "$BASE/letsencrypt:/etc/letsencrypt:ro" \
  -v "$BASE/certbot-www:/var/www/certbot:ro" \
  -v "$BASE/gen-nginx-conf:/usr/local/bin/gen-nginx-conf:ro" \
  -v "$BASE/nginx-extra:/etc/nginx/extra:ro"
[ -f "$BASE/app.env" ] && set -- "$@" --env-file "$BASE/app.env"
docker run "$@" --restart unless-stopped card-battle-nginx:latest
echo "운영 반영 — card-battle-nginx:$TAG → latest (되돌리기: sh deploy/promote.sh prev-…)"
