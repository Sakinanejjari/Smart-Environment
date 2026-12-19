#!/bin/sh
set -eu

# Créer les comptes MQTT au démarrage à partir du fichier .env.
umask 077
rm -f /tmp/passwd
mosquitto_passwd -b -c /tmp/passwd objet "$OBJ"
mosquitto_passwd -b /tmp/passwd edge "$EDGE"
mosquitto_passwd -b /tmp/passwd cloud "$CLOUD"

# Mosquitto abandonne les privilèges root au démarrage.
if [ "$(id -u)" = 0 ]; then
    chown mosquitto:mosquitto /tmp/passwd
fi
chmod 600 /tmp/passwd
exec mosquitto -c /config/mosquitto.conf
