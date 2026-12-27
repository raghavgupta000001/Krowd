FROM alpine/git:v2.49.1
RUN apk add --no-cache git-daemon
USER 1000
ENTRYPOINT ["git","-c","safe.directory=/atlas-git/krowd.git","daemon","--verbose","--reuseaddr","--export-all","--base-path=/atlas-git","/atlas-git/krowd.git"]
