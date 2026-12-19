FROM eclipse-mosquitto:2.0.22
COPY mosquitto.conf acl start.sh /config/
RUN chmod 644 /config/mosquitto.conf /config/acl /config/start.sh
CMD ["sh", "/config/start.sh"]
