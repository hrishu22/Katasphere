package com.katasphere.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidationExceptions(MethodArgumentNotValidException ex) {
        String requestId = UUID.randomUUID().toString();
        Map<String, String> errors = new HashMap<>();
        for (FieldError error : ex.getBindingResult().getFieldErrors()) {
            errors.put(error.getField(), error.getDefaultMessage());
        }

        log.warn("Validation error [req={}]: {}", requestId, errors);
        ErrorResponse response = ErrorResponse.validation(
            "The request contains invalid fields.",
            errors,
            requestId
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ErrorResponse> handleIllegalArgument(IllegalArgumentException ex) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Illegal argument [req={}]: {}", requestId, ex.getMessage());
        ErrorResponse response = ErrorResponse.of(
            "BAD_REQUEST",
            ex.getMessage(),
            requestId
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ErrorResponse> handleIllegalState(IllegalStateException ex) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Illegal state [req={}]: {}", requestId, ex.getMessage());
        ErrorResponse response = ErrorResponse.of(
            "CONFLICT",
            ex.getMessage(),
            requestId
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> handleHttpMessageNotReadable(org.springframework.http.converter.HttpMessageNotReadableException ex) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Malformed JSON request [req={}]: {}", requestId, ex.getMessage());
        ErrorResponse response = ErrorResponse.of(
            "BAD_REQUEST",
            "Malformed JSON request body.",
            requestId
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(jakarta.validation.ConstraintViolationException.class)
    public ResponseEntity<ErrorResponse> handleConstraintViolation(jakarta.validation.ConstraintViolationException ex) {
        String requestId = UUID.randomUUID().toString();
        Map<String, String> errors = new HashMap<>();
        ex.getConstraintViolations().forEach(v ->
            errors.put(v.getPropertyPath().toString(), v.getMessage())
        );
        log.warn("Constraint violation [req={}]: {}", requestId, errors);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .body(ErrorResponse.validation("The request contains invalid parameters.", errors, requestId));
    }

    @ExceptionHandler({
        org.springframework.web.bind.MissingServletRequestParameterException.class,
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class
    })
    public ResponseEntity<ErrorResponse> handleBadRequestParams(Exception ex) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Invalid request parameter [req={}]: {}", requestId, ex.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .body(ErrorResponse.of("BAD_REQUEST", "Invalid or missing request parameter.", requestId));
    }

    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMethodNotAllowed(org.springframework.web.HttpRequestMethodNotSupportedException ex) {
        String requestId = UUID.randomUUID().toString();
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
            .body(ErrorResponse.of("METHOD_NOT_ALLOWED", "HTTP method not supported for this endpoint.", requestId));
    }

    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrityViolation(org.springframework.dao.DataIntegrityViolationException ex) {
        String requestId = UUID.randomUUID().toString();
        log.warn("Data integrity conflict [req={}]: {}", requestId, ex.getMostSpecificCause().getMessage());
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .body(ErrorResponse.of("CONFLICT", "The requested change conflicts with an existing record.", requestId));
    }

    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponse> handleMaxUploadSize(org.springframework.web.multipart.MaxUploadSizeExceededException ex) {
        String requestId = UUID.randomUUID().toString();
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
            .body(ErrorResponse.of("PAYLOAD_TOO_LARGE", "Request payload exceeds the maximum allowed size.", requestId));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleGenericException(Exception ex) {
        // If the client aborted the connection (e.g. browser refresh, tab close, network abort, broken pipe),
        // do not attempt to write to the closed socket, and do not log a noisy error stack trace.
        if (isClientAbortException(ex)) {
            log.debug("Client aborted HTTP connection: {}", ex.getMessage());
            return null;
        }

        String requestId = UUID.randomUUID().toString();
        log.error("Unhandled error [req={}]: {}", requestId, ex.getMessage(), ex);
        ErrorResponse response = ErrorResponse.of(
            "INTERNAL_SERVER_ERROR",
            "An unexpected error occurred. Please try again later.",
            requestId
        );
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(response);
    }

    private boolean isClientAbortException(Throwable throwable) {
        Throwable current = throwable;
        while (current != null) {
            String className = current.getClass().getName();
            String message = current.getMessage();
            if (className.contains("ClientAbortException") ||
                (current instanceof java.io.IOException && message != null &&
                 (message.contains("Broken pipe") || message.contains("Connection reset") || message.contains("connection was aborted")))) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}
