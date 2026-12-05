# syntax=docker/dockerfile:1.7
FROM maven:3.9.9-eclipse-temurin-21-alpine AS builder
ARG MODULE=control-plane
WORKDIR /workspace

# Cache Maven dependencies first
COPY pom.xml ./
COPY common/pom.xml common/
COPY control-plane/pom.xml control-plane/
COPY probe-worker/pom.xml probe-worker/
RUN --mount=type=cache,target=/root/.m2 mvn -B -pl ${MODULE} -am dependency:go-offline

# Copy source and build fat JAR
COPY common/src common/src
COPY control-plane/src control-plane/src
COPY probe-worker/src probe-worker/src
RUN --mount=type=cache,target=/root/.m2 mvn -B -pl ${MODULE} -am package -DskipTests
RUN cp ${MODULE}/target/*.jar /workspace/app.jar

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN apk add --no-cache wget ca-certificates
COPY --from=builder /workspace/app.jar /app/app.jar

ENV JAVA_OPTS="-XX:+UseZGC -XX:+ZGenerational -XX:MaxRAMPercentage=75.0"
ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar /app/app.jar"]
