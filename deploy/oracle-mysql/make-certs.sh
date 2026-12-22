#!/usr/bin/env bash
# Issues a private CA and a server certificate for this MySQL server.
# Usage: ./make-certs.sh <server-public-ip> [dns-name]
# The IP (and DNS name, if given) go into the certificate's subjectAltName, which is what lets the
# app verify the server with DB_SSL_MODE=VERIFY_CA. Re-run with the new IP if the IP ever changes.
set -euo pipefail
IP="${1:?usage: ./make-certs.sh <server-public-ip> [dns-name]}"
DNS="${2:-}"
cd "$(dirname "$0")"
mkdir -p certs && cd certs
SAN="IP:${IP}"
[ -n "$DNS" ] && SAN="${SAN},DNS:${DNS}"

openssl genrsa -out ca-key.pem 4096 2>/dev/null
openssl req -x509 -new -key ca-key.pem -sha256 -days 3650 -subj "/CN=Falchion HRMS MySQL CA" -out ca.pem
openssl genrsa -out server-key.pem 2048 2>/dev/null
openssl req -new -key server-key.pem -subj "/CN=${DNS:-$IP}" -out server.csr
printf "subjectAltName=%s\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" "$SAN" > server.ext
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -sha256 -days 825 \
  -extfile server.ext -out server-cert.pem 2>/dev/null
rm -f server.csr server.ext ca.srl
# MySQL runs as uid 999 in the official image and must be able to read the key.
chmod 644 ca.pem server-cert.pem server-key.pem
chmod 600 ca-key.pem
echo "Certificates written to $(pwd) for ${SAN}"
echo "Keep ca-key.pem off the server once you're done; it only issues new certificates."
