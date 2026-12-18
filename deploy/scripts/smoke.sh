#!/usr/bin/env bash
# API smoke test: health, CORS, proxy/HSTS, products, auth, basket, address, order, admin.
#
#   deploy/scripts/smoke.sh                                   # local: http://localhost:8080
#   API_URL=https://api.example.com ORIGIN=https://shopapp.pages.dev deploy/scripts/smoke.sh
#
# Optional: ADMIN_EMAIL + ADMIN_PASSWORD (env) to check admin access; if only ADMIN_EMAIL is
# set, the password is asked for without echo. PUBLIC_HOST = Host header for the local HSTS check.
# NOTE: creates a throwaway customer (smoke-<time>@example.invalid) with one order. On the public
# demo that order is visible in the admin panel.
# Tokens and passwords are never printed.
set -u
B=${API_URL:-http://localhost:${API_HOST_PORT:-8080}}; B=${B%/}
ORIGIN=${ORIGIN:-http://localhost:3000}
PUBLIC_HOST=${PUBLIC_HOST:-api.example.com}
command -v python3 >/dev/null && command -v curl >/dev/null || { echo "needs curl and python3" >&2; exit 2; }
if [ -n "${ADMIN_EMAIL:-}" ] && [ -z "${ADMIN_PASSWORD:-}" ]; then read -r -s -p "Admin password: " ADMIN_PASSWORD; echo; fi

pass=0; fail=0
check(){ if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 (got '$2', want '$3')"; fail=$((fail+1)); fi; }
j(){ python3 -c 'import sys,json
try: d=json.load(sys.stdin); print(eval(sys.argv[1]))
except Exception: print("")' "$1"; }
code(){ curl -s -o /dev/null -w '%{http_code}' "$@"; }
login(){ python3 -c 'import json,sys;print(json.dumps({"email":sys.argv[1],"sifre":sys.argv[2]}))' "$1" "$2" \
  | curl -s -H 'Content-Type: application/json' --data-binary @- "$B/api/auth/login" | j 'd.get("accessToken","")'; }
echo "Target: $B  (origin $ORIGIN)"

check "health" "$(code $B/health)" 200
check "swagger hidden in Production" "$(code $B/swagger/index.html)" 404
check "CORS preflight for allowed origin" "$(code -X OPTIONS -H "Origin: $ORIGIN" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,authorization' $B/api/auth/login)" 204
check "CORS refuses a foreign origin" "$(curl -s -D - -o /dev/null -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST' $B/api/auth/login | grep -ci '^access-control-allow-origin')" 0
if [[ $B == https://* ]]; then
  check "HSTS over the public HTTPS URL" "$(curl -s -D - -o /dev/null $B/health | grep -ci '^strict-transport-security')" 1
  check "plain HTTP is not served as an API response" "$(code http://${B#https://}/health | grep -c '^200$')" 0
else
  check "HSTS only for trusted forwarded https" "$(curl -s -D - -o /dev/null -H "Host: $PUBLIC_HOST" -H 'X-Forwarded-Proto: https' $B/health | grep -ci '^strict-transport-security')" 1
  check "no redirect loop for forwarded https" "$(code -H "Host: $PUBLIC_HOST" -H 'X-Forwarded-Proto: https' $B/health)" 200
fi

PRODUCTS=$(curl -s $B/api/urun)
check "product listing returns products" "$([ "$(echo "$PRODUCTS" | j 'len(d)')" -ge 1 ] 2>/dev/null && echo yes)" yes
PID=$(echo "$PRODUCTS" | j 'd[0]["id"]')
VID=$(curl -s $B/api/urun/$PID/varyantlar | j 'd[0]["id"]')

EMAIL="smoke-$(date +%s)-$RANDOM@example.invalid"
PW="Smoke$(openssl rand -hex 6)1"
check "register" "$(python3 -c 'import json,sys;print(json.dumps({"ad":"Smoke","soyad":"Test","email":sys.argv[1],"sifre":sys.argv[2]}))' "$EMAIL" "$PW" | code -H 'Content-Type: application/json' --data-binary @- $B/api/auth/register)" 201
TOKEN=$(login "$EMAIL" "$PW")
check "login returns a token" "$([ ${#TOKEN} -gt 20 ] && echo yes)" yes
A="Authorization: Bearer $TOKEN"
check "auth/me" "$(code -H "$A" $B/api/auth/me)" 200
check "basket requires a token" "$(code $B/api/sepet)" 401

SEPET=$(curl -s -X POST -H "$A" $B/api/sepet | j 'd["id"]')
check "add variant to basket" "$(code -H "$A" -H 'Content-Type: application/json' -d "{\"sepetId\":\"$SEPET\",\"urunVaryantId\":\"$VID\",\"urunMiktar\":1}" $B/api/sepet/$SEPET/urunler | cut -c1)" 2
check "basket has 1 line" "$(curl -s -H "$A" $B/api/sepet/$SEPET/urunler | j 'len(d)')" 1
check "order without address is refused" "$(code -X POST -H "$A" $B/api/siparis)" 409
check "add delivery address" "$(code -H "$A" -H 'Content-Type: application/json' -d '{"adresBilgisi":"Demo Sokak No:1","ulke":90,"sehir":6,"ilce":1,"mahalle":1,"postaKodu":6000,"telefon":"+905550000000"}' $B/api/profile/addresses)" 201
check "place order" "$(code -X POST -H "$A" $B/api/siparis | cut -c1)" 2
check "order history lists it" "$(curl -s -H "$A" $B/api/siparis | j 'len(d)')" 1
check "customer is blocked from admin API" "$(code -H "$A" $B/api/admin/siparisler)" 403

if [ -n "${ADMIN_EMAIL:-}" ]; then
  AT=$(login "$ADMIN_EMAIL" "$ADMIN_PASSWORD")
  check "admin can list all orders" "$(code -H "Authorization: Bearer $AT" $B/api/admin/siparisler)" 200
else
  echo "SKIP admin check (set ADMIN_EMAIL)"
fi
echo "== $pass passed, $fail failed"; [ $fail -eq 0 ]
