# Multi-stage Dockerfile for Katasphere Spring Boot Backend
# Stage 1: Build stage
FROM maven:3.9-eclipse-temurin-17-alpine AS builder
WORKDIR /app
COPY pom.xml .
COPY src ./src
RUN mvn clean package -DskipTests

# Stage 2: Runtime stage with JDK, Python 3, and Node.js for code execution sandboxing
FROM eclipse-temurin:17-jdk-alpine
WORKDIR /app

# Install Python 3 and Node.js so local execution engine supports all languages
RUN apk add --no-cache python3 nodejs

# Create non-root user and assign ownership of application artifact
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --chown=appuser:appgroup --from=builder /app/target/katasphere-backend.jar app.jar
USER appuser

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" > /dev/null || exit 1

ENTRYPOINT ["sh", "-c", "exec java -Djava.security.egd=file:/dev/./urandom -XX:TieredStopAtLevel=1 -Dspring.jmx.enabled=false -Xms64m -Xmx384m -jar app.jar"]
