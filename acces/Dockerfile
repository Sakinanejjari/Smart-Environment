FROM nginx:1.28-alpine
RUN apk add --no-cache apache2-utils
COPY nginx.conf /etc/nginx/nginx.conf
COPY demarrer.sh /demarrer.sh
ENTRYPOINT ["sh","/demarrer.sh"]
