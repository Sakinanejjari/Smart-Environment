#!/bin/sh
set -eu
umask 077
: "${WEB:?Mot de passe WEB absent}"
# Entrée standard : ne pas placer le mot de passe dans les arguments de htpasswd.
printf '%s\n' "$WEB" | htpasswd -niB etudiant > /etc/nginx/htpasswd
chown root:nginx /etc/nginx/htpasswd
chmod 640 /etc/nginx/htpasswd
exec nginx -g 'daemon off;'
