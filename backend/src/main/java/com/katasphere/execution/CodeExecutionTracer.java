package com.katasphere.execution;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.katasphere.execution.dto.TraceDtos.TraceCodeRequest;
import com.katasphere.execution.dto.TraceDtos.TraceCodeResponse;
import com.katasphere.execution.dto.TraceDtos.TraceStepDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class CodeExecutionTracer {

    private static final Logger log = LoggerFactory.getLogger(CodeExecutionTracer.class);
    private static final int MAX_TRACE_STEPS = 120;
    private static final long TRACE_TIMEOUT_MS = 5000L;
    private static final String TRACE_MARKER = "__KS_TRACE_JSON__:";
    private static final int MAX_CONCURRENT_TRACES = 4;

    private final Semaphore traceSemaphore = new Semaphore(MAX_CONCURRENT_TRACES, true);
    private final Map<String, String> resolvedCommandCache = new ConcurrentHashMap<>();
    private final CodeSecurityValidator securityValidator;
    private final ObjectMapper objectMapper;

    public CodeExecutionTracer(
        CodeSecurityValidator securityValidator,
        ObjectMapper objectMapper
    ) {
        this.securityValidator = securityValidator;
        this.objectMapper = objectMapper;
    }

    public TraceCodeResponse trace(TraceCodeRequest request) {
        String language = request.language() != null ? request.language().trim().toUpperCase() : "PYTHON";
        String sourceCode = request.code() != null ? request.code().replace("\r\n", "\n") : "";
        String input = request.input() != null ? request.input().trim() : "";
        List<String> codeLines = Arrays.asList(sourceCode.split("\n", -1));

        CodeSecurityValidator.SecurityCheckResult sec = securityValidator.validate(language, sourceCode);
        if (!sec.safe()) {
            return new TraceCodeResponse(
                false, "BLOCKED", language, codeLines, "", "", 0L, sec.violationReason(), List.of()
            );
        }

        long start = System.currentTimeMillis();
        boolean acquired = false;
        try {
            acquired = traceSemaphore.tryAcquire(3, TimeUnit.SECONDS);
            if (!acquired) {
                return new TraceCodeResponse(
                    false, "BUSY", language, codeLines, "", "",
                    System.currentTimeMillis() - start,
                    "Execution tracer is currently at capacity. Please retry in a moment.",
                    List.of()
                );
            }
            return switch (language) {
                case "PYTHON" -> tracePython(sourceCode, codeLines, input, start);
                case "JAVASCRIPT", "TYPESCRIPT" -> traceJavaScript(sourceCode, codeLines, input, start);
                case "JAVA" -> traceJava(sourceCode, codeLines, input, start);
                default -> traceFallback(language, sourceCode, codeLines, input, start);
            };
        } catch (Exception e) {
            log.warn("Execution trace failed for {}: {}", language, e.getMessage());
            long elapsed = System.currentTimeMillis() - start;
            return new TraceCodeResponse(
                false, "ERROR", language, codeLines, "", "", elapsed, e.getMessage(), List.of()
            );
        } finally {
            if (acquired) {
                traceSemaphore.release();
            }
        }
    }

    // =========================================================================
    // 1. PYTHON REAL EXECUTION TRACER (sys.settrace)
    // =========================================================================
    private TraceCodeResponse tracePython(String sourceCode, List<String> codeLines, String input, long startMs) throws Exception {
        Path tempDir = Files.createTempDirectory("ks_trace_py_");
        try {
            Path userFile = tempDir.resolve("user_solution.py");
            Files.writeString(userFile, sourceCode, StandardCharsets.UTF_8);

            Path driverFile = tempDir.resolve("trace_driver.py");
            String b64Input = Base64.getEncoder().encodeToString(input.getBytes(StandardCharsets.UTF_8));
            String driverCode = """
                import ast, base64, sys, os, json, io, inspect, re

                USER_FILE = os.path.abspath(os.path.join(os.path.dirname(__file__), 'user_solution.py'))
                with open(USER_FILE, 'r', encoding='utf-8') as f:
                    USER_LINES = f.read().splitlines()

                MAX_STEPS = %d
                steps = []
                prev_vars = {}
                stdout_buf = io.StringIO()

                def serialize_val(v, depth=0):
                    if depth > 3:
                        return str(v)
                    if v is None or isinstance(v, (bool, int, float)):
                        return v
                    if isinstance(v, str):
                        return v if len(v) <= 120 else v[:117] + '...'
                    if isinstance(v, (list, tuple)):
                        return [serialize_val(x, depth + 1) for x in v[:40]]
                    if isinstance(v, set):
                        return [serialize_val(x, depth + 1) for x in sorted(list(v), key=lambda z: str(z))[:40]]
                    if isinstance(v, dict):
                        out = {}
                        for idx, (k, val) in enumerate(v.items()):
                            if idx >= 30:
                                break
                            out[str(k)] = serialize_val(val, depth + 1)
                        return out
                    if hasattr(v, 'val') and hasattr(v, 'next'):
                        vals = []
                        cur = v
                        seen = set()
                        while cur is not None and id(cur) not in seen and len(vals) < 20:
                            seen.add(id(cur))
                            vals.append(cur.val)
                            cur = cur.next
                        return vals
                    return str(v)[:100]

                def snapshot_locals(frame_locals):
                    snap = {}
                    for k, v in frame_locals.items():
                        if k.startswith('__') or k == 'self':
                            continue
                        if callable(v) or inspect.ismodule(v) or inspect.isclass(v):
                            continue
                        snap[k] = serialize_val(v)
                    return snap

                def make_desc(event, line_text, changed, ret_val):
                    if event == 'CALL':
                        return 'Entered function: ' + line_text.strip()
                    if event == 'RETURN':
                        return 'Returning ' + json.dumps(ret_val)
                    if changed:
                        return 'Executed line & updated: ' + ', '.join(changed)
                    return 'Executed: ' + line_text.strip()

                def tracer(frame, event, arg):
                    global prev_vars
                    if os.path.abspath(frame.f_code.co_filename) != USER_FILE:
                        return tracer
                    if frame.f_code.co_name == '<module>':
                        return tracer
                    if event not in ('call', 'line', 'return'):
                        return tracer
                    if len(steps) >= MAX_STEPS:
                        return None

                    lineno = frame.f_lineno
                    if lineno < 1 or lineno > len(USER_LINES):
                        return tracer

                    line_text = USER_LINES[lineno - 1]
                    cur_vars = snapshot_locals(frame.f_locals)
                    changed = [k for k, v in cur_vars.items() if k not in prev_vars or prev_vars[k] != v]
                    ev_name = event.upper()
                    ret_serialized = serialize_val(arg) if event == 'return' else None

                    steps.append({
                        'stepIndex': len(steps),
                        'lineNumber': lineno,
                        'codeLine': line_text,
                        'event': ev_name,
                        'description': make_desc(ev_name, line_text, changed, ret_serialized),
                        'variables': cur_vars,
                        'changedVariables': changed,
                        'returnValue': ret_serialized,
                        'stdout': stdout_buf.getvalue()[:1000]
                    })
                    prev_vars = cur_vars
                    return tracer

                def parse_input(raw_str):
                    scope = {}
                    if not raw_str.strip():
                        return scope
                    # Split top-level assignments like nums = [2,7,11,15], target = 9
                    tokens = []
                    buf = []
                    depth = 0
                    in_str = None
                    for ch in raw_str:
                        if in_str:
                            buf.append(ch)
                            if ch == in_str:
                                in_str = None
                        else:
                            if ch in ('"', "'"):
                                in_str = ch
                                buf.append(ch)
                            elif ch in '([{':
                                depth += 1
                                buf.append(ch)
                            elif ch in ')]}':
                                depth = max(0, depth - 1)
                                buf.append(ch)
                            elif ch in ',;\\n' and depth == 0:
                                part = ''.join(buf).strip()
                                if part:
                                    tokens.append(part)
                                buf = []
                            else:
                                buf.append(ch)
                    tail = ''.join(buf).strip()
                    if tail:
                        tokens.append(tail)

                    for idx, tok in enumerate(tokens):
                        if '=' in tok:
                            k, v = tok.split('=', 1)
                            k = k.strip()
                            v = v.strip().replace('true', 'True').replace('false', 'False').replace('null', 'None')
                            try:
                                scope[k] = ast.literal_eval(v)
                            except Exception:
                                scope[k] = v.strip('\"\\'')
                        else:
                            v = tok.replace('true', 'True').replace('false', 'False').replace('null', 'None')
                            try:
                                scope['arg' + str(idx)] = ast.literal_eval(v)
                            except Exception:
                                scope['arg' + str(idx)] = tok
                    return scope

                raw_input = base64.b64decode('%s').decode('utf-8')
                scope = parse_input(raw_input)
                ns = {'__name__': 'user_solution', '__file__': USER_FILE}
                actual_output = ''
                error_msg = None

                orig_stdout = sys.stdout
                sys.stdout = stdout_buf
                try:
                    with open(USER_FILE, 'r', encoding='utf-8') as f:
                        compiled = compile(f.read(), USER_FILE, 'exec')
                    exec(compiled, ns)

                    target_func = None
                    if 'Solution' in ns and inspect.isclass(ns['Solution']):
                        inst = ns['Solution']()
                        for name, member in inspect.getmembers(inst, predicate=inspect.ismethod):
                            if not name.startswith('_'):
                                target_func = member
                                break
                    if target_func is None:
                        for name, val in ns.items():
                            if callable(val) and not name.startswith('_') and getattr(val, '__code__', None) and os.path.abspath(val.__code__.co_filename) == USER_FILE:
                                target_func = val
                                break

                    if target_func is not None:
                        sig = inspect.signature(target_func)
                        params = [p for p in sig.parameters.keys() if p != 'self']
                        args = [scope[p] for p in params if p in scope]
                        if len(args) != len(params):
                            args = list(scope.values())[:len(params)]
                        sys.settrace(tracer)
                        res = target_func(*args)
                        sys.settrace(None)
                        if isinstance(res, bool):
                            actual_output = str(res).lower()
                        elif isinstance(res, (list, dict)):
                            actual_output = json.dumps(res, separators=(',', ':'))
                        else:
                            actual_output = str(res)
                except Exception as e:
                    sys.settrace(None)
                    error_msg = str(e)
                finally:
                    sys.settrace(None)
                    sys.stdout = orig_stdout

                payload = {
                    'actualOutput': actual_output,
                    'userStdout': stdout_buf.getvalue()[:4000],
                    'error': error_msg,
                    'steps': steps
                }
                print('%s' + json.dumps(payload))
                """.formatted(MAX_TRACE_STEPS, b64Input, TRACE_MARKER);

            Files.writeString(driverFile, driverCode, StandardCharsets.UTF_8);

            String pythonCmd = resolveCommand("python3", "python");
            // -I: isolated mode (ignore PYTHON* env & user site-packages), -B: no .pyc bytecode writes
            ProcessResult pr = runCommand(List.of(pythonCmd, "-I", "-B", driverFile.toString()), tempDir);
            return parseTraceProcessOutput("PYTHON_SETTRACE", "PYTHON", codeLines, pr, startMs);
        } finally {
            deleteQuietly(tempDir);
        }
    }

    // =========================================================================
    // 2. JAVASCRIPT REAL EXECUTION TRACER (Instrumented Node.js)
    // =========================================================================
    private TraceCodeResponse traceJavaScript(String sourceCode, List<String> codeLines, String input, long startMs) throws Exception {
        Path tempDir = Files.createTempDirectory("ks_trace_js_");
        try {
            String instrumented = instrumentJavaScript(sourceCode);
            Path driverFile = tempDir.resolve("trace_driver.js");

            String b64JsInput = Base64.getEncoder().encodeToString(input.getBytes(StandardCharsets.UTF_8));
            String escapedLinesJson = objectMapper.writeValueAsString(codeLines);

            String driver = """
                const __KS_LINES = %s;
                const __KS_MAX = %d;
                const __KS_STEPS = [];
                let __KS_PREV = {};
                let __KS_STDOUT = '';
                const __origLog = console.log;
                console.log = (...args) => {
                  __KS_STDOUT += args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') + '\\n';
                };

                function __ksSer(v, depth = 0) {
                  if (depth > 3) return String(v);
                  if (v === null || v === undefined) return v === undefined ? 'undefined' : null;
                  if (typeof v === 'boolean' || typeof v === 'number') return v;
                  if (typeof v === 'string') return v.length > 120 ? v.slice(0, 117) + '...' : v;
                  if (Array.isArray(v)) return v.slice(0, 40).map(x => __ksSer(x, depth + 1));
                  if (v instanceof Map) {
                    const obj = {};
                    let c = 0;
                    for (const [k, val] of v.entries()) {
                      if (c++ >= 30) break;
                      obj[String(k)] = __ksSer(val, depth + 1);
                    }
                    return obj;
                  }
                  if (v instanceof Set) {
                    return Array.from(v).slice(0, 40).map(x => __ksSer(x, depth + 1));
                  }
                  if (typeof v === 'object') {
                    const obj = {};
                    let c = 0;
                    for (const [k, val] of Object.entries(v)) {
                      if (c++ >= 30) break;
                      if (typeof val !== 'function') obj[k] = __ksSer(val, depth + 1);
                    }
                    return obj;
                  }
                  return String(v);
                }

                function __ksStep(lineNo, event, varsObj, retVal) {
                  if (__KS_STEPS.length >= __KS_MAX) return;
                  const snap = {};
                  for (const [k, v] of Object.entries(varsObj || {})) {
                    snap[k] = __ksSer(v);
                  }
                  const changed = Object.keys(snap).filter(k => JSON.stringify(__KS_PREV[k]) !== JSON.stringify(snap[k]));
                  const lineText = __KS_LINES[lineNo - 1] || '';
                  let desc = 'Executed: ' + lineText.trim();
                  if (event === 'CALL') desc = 'Entered function: ' + lineText.trim();
                  else if (event === 'RETURN') desc = 'Returning ' + JSON.stringify(__ksSer(retVal));
                  else if (changed.length > 0) desc = 'Updated ' + changed.join(', ');
                  __KS_STEPS.push({
                    stepIndex: __KS_STEPS.length,
                    lineNumber: lineNo,
                    codeLine: lineText,
                    event,
                    description: desc,
                    variables: snap,
                    changedVariables: changed,
                    returnValue: event === 'RETURN' ? __ksSer(retVal) : null,
                    stdout: __KS_STDOUT.slice(0, 1000)
                  });
                  __KS_PREV = snap;
                }

                %s

                function __ksParseInput(raw) {
                  const scope = {};
                  if (!raw || !raw.trim()) return scope;
                  const tokens = [];
                  let buf = '', depth = 0, inStr = null;
                  for (const ch of raw) {
                    if (inStr) {
                      buf += ch;
                      if (ch === inStr) inStr = null;
                    } else if (ch === '"' || ch === "'") {
                      inStr = ch; buf += ch;
                    } else if ('([{'.includes(ch)) {
                      depth++; buf += ch;
                    } else if (')]}'.includes(ch)) {
                      depth = Math.max(0, depth - 1); buf += ch;
                    } else if ((ch === ',' || ch === ';' || ch === '\\n') && depth === 0) {
                      if (buf.trim()) tokens.push(buf.trim());
                      buf = '';
                    } else {
                      buf += ch;
                    }
                  }
                  if (buf.trim()) tokens.push(buf.trim());
                  tokens.forEach((tok, idx) => {
                    const eq = tok.indexOf('=');
                    if (eq > -1) {
                      const k = tok.slice(0, eq).trim();
                      const v = tok.slice(eq + 1).trim();
                      try { scope[k] = JSON.parse(v); } catch { scope[k] = v.replace(/^['"]|['"]$/g, ''); }
                    } else {
                      try { scope['arg' + idx] = JSON.parse(tok); } catch { scope['arg' + idx] = tok; }
                    }
                  });
                  return scope;
                }

                let __ksActual = '';
                let __ksError = null;
                try {
                  const scope = __ksParseInput(Buffer.from('%s', 'base64').toString('utf8'));
                  const fnName = %s;
                  const fn = typeof fnName === 'function' ? fnName : null;
                  if (fn) {
                    const res = fn(...Object.values(scope));
                    __ksActual = typeof res === 'object' ? JSON.stringify(res) : String(res);
                    if (__KS_STEPS.length === 0 || __KS_STEPS[__KS_STEPS.length - 1].event !== 'RETURN') {
                      __ksStep(__KS_LINES.length, 'RETURN', __KS_PREV, res);
                    }
                  }
                } catch (e) {
                  __ksError = e && e.message ? e.message : String(e);
                }

                __origLog('%s' + JSON.stringify({
                  actualOutput: __ksActual,
                  userStdout: __KS_STDOUT.slice(0, 4000),
                  error: __ksError,
                  steps: __KS_STEPS
                }));
                """.formatted(
                escapedLinesJson,
                MAX_TRACE_STEPS,
                instrumented,
                b64JsInput,
                extractJsFunctionName(sourceCode),
                TRACE_MARKER
            );

            Files.writeString(driverFile, driver, StandardCharsets.UTF_8);
            ProcessResult pr = runCommand(List.of("node", "--max-old-space-size=128", driverFile.toString()), tempDir);
            TraceCodeResponse res = parseTraceProcessOutput("JS_INSTRUMENTED", "JAVASCRIPT", codeLines, pr, startMs);
            if (res.tracedFromUserCode() && !res.steps().isEmpty()) {
                return res;
            }
            return traceFallback("JAVASCRIPT", sourceCode, codeLines, input, startMs);
        } finally {
            deleteQuietly(tempDir);
        }
    }

    private String extractJsFunctionName(String sourceCode) {
        Matcher m1 = Pattern.compile("function\\s+([a-zA-Z0-9_$]+)\\s*\\(").matcher(sourceCode);
        if (m1.find()) return m1.group(1);
        Matcher m2 = Pattern.compile("(?:const|let|var)\\s+([a-zA-Z0-9_$]+)\\s*=\\s*(?:function|\\([^)]*\\)\\s*=>)").matcher(sourceCode);
        if (m2.find()) return m2.group(1);
        return "solution";
    }

    private String instrumentJavaScript(String sourceCode) {
        String[] lines = sourceCode.split("\n", -1);
        List<String> knownVars = new ArrayList<>();
        StringBuilder out = new StringBuilder();
        boolean insideFn = false;
        int braceDepth = 0;

        Pattern fnSig = Pattern.compile("(?:function\\s+[a-zA-Z0-9_$]+\\s*\\(([^)]*)\\)|(?:const|let|var)\\s+[a-zA-Z0-9_$]+\\s*=\\s*\\(([^)]*)\\)\\s*=>)");
        Pattern varDecl = Pattern.compile("(?:let|const|var)\\s+([a-zA-Z_$][a-zA-Z0-9_$]*)");

        for (int i = 0; i < lines.length; i++) {
            int lineNo = i + 1;
            String line = lines[i];
            String trimmed = line.trim();

            Matcher fm = fnSig.matcher(trimmed);
            if (!insideFn && fm.find()) {
                String params = fm.group(1) != null ? fm.group(1) : fm.group(2);
                if (params != null) {
                    for (String p : params.split(",")) {
                        String pn = p.trim().split("=")[0].trim();
                        if (!pn.isBlank() && pn.matches("[a-zA-Z_$][a-zA-Z0-9_$]*") && !knownVars.contains(pn)) {
                            knownVars.add(pn);
                        }
                    }
                }
            }

            Matcher vm = varDecl.matcher(trimmed);
            while (vm.find()) {
                String vn = vm.group(1);
                if (!knownVars.contains(vn)) {
                    knownVars.add(vn);
                }
            }

            String varsCapture = buildJsSafeVarsExpr(knownVars);

            if (insideFn && trimmed.startsWith("return ")) {
                String retExpr = trimmed.substring(7).replaceAll(";\\s*$", "");
                out.append("  { const __ksR = (").append(retExpr).append("); __ksStep(")
                    .append(lineNo).append(", 'RETURN', ").append(varsCapture).append(", __ksR); return __ksR; }\n");
            } else {
                out.append(line).append("\n");
                if (!insideFn && fm.reset(trimmed).find() && trimmed.contains("{")) {
                    insideFn = true;
                    braceDepth = countBraces(trimmed);
                    out.append("  __ksStep(").append(lineNo).append(", 'CALL', ").append(varsCapture).append(", null);\n");
                    continue;
                }
                if (insideFn) {
                    braceDepth += countBraces(trimmed);
                    if (braceDepth <= 0) {
                        insideFn = false;
                        continue;
                    }
                    boolean isExecutableLine = !trimmed.isEmpty()
                        && !trimmed.startsWith("//")
                        && !trimmed.startsWith("/*")
                        && !trimmed.startsWith("*")
                        && !trimmed.equals("{")
                        && !trimmed.equals("}")
                        && !trimmed.startsWith("else")
                        && (trimmed.endsWith(";") || trimmed.endsWith("{"));
                    if (isExecutableLine) {
                        out.append("  __ksStep(").append(lineNo).append(", 'LINE', ").append(varsCapture).append(", null);\n");
                    }
                }
            }
        }
        return out.toString();
    }

    private String buildJsSafeVarsExpr(List<String> vars) {
        if (vars.isEmpty()) return "{}";
        StringBuilder sb = new StringBuilder("(() => { const _v = {}; ");
        for (String v : vars) {
            sb.append("try { if (typeof ").append(v).append(" !== 'undefined') _v['").append(v).append("'] = ").append(v).append("; } catch(_e) {} ");
        }
        sb.append("return _v; })()");
        return sb.toString();
    }

    // =========================================================================
    // 3. JAVA REAL EXECUTION TRACER (In-process Javac + Source Instrumentation)
    // =========================================================================
    private TraceCodeResponse traceJava(String sourceCode, List<String> codeLines, String input, long startMs) throws Exception {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            return traceFallback("JAVA", sourceCode, codeLines, input, startMs);
        }

        // Attempt 1: Instrument user's exact Java code and compile + execute in-process
        try {
            TraceCodeResponse instrumentedResult = compileAndRunJavaTracer(compiler, sourceCode, codeLines, input, true, startMs);
            if (instrumentedResult != null && instrumentedResult.tracedFromUserCode()) {
                return instrumentedResult;
            }
        } catch (Exception e) {
            log.debug("Java instrumented trace fell back cleanly: {}", e.getMessage());
        }

        // Attempt 2: Run uninstrumented Java solution for real return value + clean code trace
        TraceCodeResponse plainResult = compileAndRunJavaTracer(compiler, sourceCode, codeLines, input, false, startMs);
        if (plainResult != null) {
            return plainResult;
        }
        return traceFallback("JAVA", sourceCode, codeLines, input, startMs);
    }

    private TraceCodeResponse compileAndRunJavaTracer(
        JavaCompiler compiler,
        String sourceCode,
        List<String> codeLines,
        String input,
        boolean instrument,
        long startMs
    ) throws Exception {
        Path tempDir = Files.createTempDirectory("ks_trace_java_");
        try {
            StringBuilder userImports = new StringBuilder();
            List<String> bodyLines = new ArrayList<>();
            Map<Integer, Integer> bodyIndexToOrigLine = new HashMap<>();

            String[] rawLines = sourceCode.split("\n", -1);
            for (int i = 0; i < rawLines.length; i++) {
                String trimmed = rawLines[i].trim();
                if (trimmed.startsWith("package ")) continue;
                if (trimmed.startsWith("import ")) {
                    userImports.append(rawLines[i]).append("\n");
                } else {
                    bodyIndexToOrigLine.put(bodyLines.size(), i + 1);
                    bodyLines.add(rawLines[i]);
                }
            }

            String className = "Solution";
            String joinedBody = String.join("\n", bodyLines);
            Matcher cm = Pattern.compile("(?:public\\s+)?class\\s+([A-Za-z_][A-Za-z0-9_]*)").matcher(joinedBody);
            if (cm.find()) {
                String candidate = cm.group(1);
                if (candidate.matches("^[A-Za-z_][A-Za-z0-9_]*$")) {
                    className = candidate;
                }
            }

            String processedUserCode = instrument
                ? instrumentJavaClass(bodyLines, bodyIndexToOrigLine, className)
                : joinedBody.replaceAll("public\\s+class\\s+" + className + "\\b", "class " + className);

            // Base64-encode input to prevent Java Unicode-escape (\u0022) string literal breakout
            String b64Input = Base64.getEncoder().encodeToString(input.getBytes(StandardCharsets.UTF_8));

            String fullJavaSource = buildJavaTraceHarness(userImports.toString(), processedUserCode, className, b64Input);
            Path sourceFile = tempDir.resolve("KsTraceMain.java");
            Files.writeString(sourceFile, fullJavaSource, StandardCharsets.UTF_8);

            DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
            try (StandardJavaFileManager fileManager = compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8)) {
                Iterable<? extends JavaFileObject> units = fileManager.getJavaFileObjectsFromFiles(List.of(sourceFile.toFile()));
                JavaCompiler.CompilationTask task = compiler.getTask(
                    null, fileManager, diagnostics, List.of("-d", tempDir.toString()), null, units
                );
                boolean compiled = Boolean.TRUE.equals(task.call());
                if (!compiled) {
                    if (instrument) {
                        return null; // trigger fallback to uninstrumented execution
                    }
                    StringBuilder err = new StringBuilder();
                    for (Diagnostic<? extends JavaFileObject> d : diagnostics.getDiagnostics()) {
                        if (d.getKind() == Diagnostic.Kind.ERROR) {
                            err.append(d.getMessage(Locale.ENGLISH)).append("\n");
                        }
                    }
                    return new TraceCodeResponse(
                        false, "JAVA_COMPILE_ERROR", "JAVA", codeLines, "", "",
                        System.currentTimeMillis() - startMs, err.toString().trim(), List.of()
                    );
                }
            }

            // Execute compiled KsTraceMain in an isolated OS subprocess (never in-process URLClassLoader)
            // with strict heap limit (-Xmx64m), stripped environment variables, and hard process-tree kill on timeout.
            String javaBin = resolveJavaTool("java");
            ProcessResult pr = runCommand(List.of(
                javaBin,
                "-cp", tempDir.toAbsolutePath().toString(),
                "-Xmx64m",
                "-Xms16m",
                "-XX:+UseSerialGC",
                "-XX:TieredStopAtLevel=1",
                "KsTraceMain"
            ), tempDir);
            return parseTraceProcessOutput(
                instrument ? "JAVA_INSTRUMENTED" : "JAVA_RUNTIME_FALLBACK",
                "JAVA",
                codeLines,
                pr,
                startMs
            );
        } finally {
            deleteQuietly(tempDir);
        }
    }

    private String instrumentJavaClass(List<String> bodyLines, Map<Integer, Integer> idxToOrigLine, String className) {
        StringBuilder out = new StringBuilder();
        // Stack of scopes -> variable names visible in that block scope
        Deque<List<String>> scopes = new ArrayDeque<>();
        int classBraceDepth = 0;
        boolean inClass = false;
        boolean inMethod = false;
        int methodStartDepth = 0;

        Pattern methodSig = Pattern.compile(
            "^(?:public|private|protected)?\\s*(?:static\\s+)?[A-Za-z0-9_<>\\[\\],\\s]+\\s+([a-zA-Z_][a-zA-Z0-9_]*)\\s*\\(([^)]*)\\)\\s*\\{?$"
        );
        Pattern varDecl = Pattern.compile(
            "^(?:final\\s+)?(?:int|long|double|float|boolean|char|byte|short|String|Integer|Long|Double|Boolean|Character|StringBuilder|var|" +
            "(?:Hash|Tree|LinkedHash)?Map<[^>]+>|(?:Array|Linked)?List<[^>]+>|(?:Hash|Tree|LinkedHash)?Set<[^>]+>|" +
            "Stack<[^>]+>|Deque<[^>]+>|ArrayDeque<[^>]+>|Queue<[^>]+>|PriorityQueue<[^>]+>)" +
            "(?:\\[\\])*\\s+([a-zA-Z_][a-zA-Z0-9_]*)\\s*(?:=|;|\\))"
        );
        Pattern forInitVar = Pattern.compile(
            "for\\s*\\(\\s*(?:final\\s+)?(?:int|long|char|String|Integer|double|var|Map\\.Entry<[^>]+>)\\s+([a-zA-Z_][a-zA-Z0-9_]*)\\s*(?:=|:)"
        );

        for (int i = 0; i < bodyLines.size(); i++) {
            int origLine = idxToOrigLine.getOrDefault(i, i + 1);
            String line = bodyLines.get(i).replaceAll("public\\s+class\\s+" + className, "class " + className);
            String trimmed = line.trim();

            if (!inClass && trimmed.contains("class " + className)) {
                inClass = true;
                classBraceDepth += countBraces(trimmed);
                out.append(line).append("\n");
                continue;
            }

            if (inClass && !inMethod) {
                Matcher mm = methodSig.matcher(trimmed);
                if (mm.find() && !trimmed.startsWith("class ") && !trimmed.startsWith("if") && !trimmed.startsWith("for")
                    && !trimmed.startsWith("while") && trimmed.endsWith("{")) {
                    inMethod = true;
                    methodStartDepth = classBraceDepth;
                    classBraceDepth += countBraces(trimmed);
                    scopes.clear();
                    List<String> paramScope = new ArrayList<>();
                    String params = mm.group(2);
                    if (params != null && !params.isBlank()) {
                        for (String p : params.split(",")) {
                            String[] parts = p.trim().split("\\s+");
                            if (parts.length >= 2) {
                                String pname = parts[parts.length - 1].replaceAll("[^a-zA-Z0-9_]", "");
                                if (!pname.isBlank() && !paramScope.contains(pname)) {
                                    paramScope.add(pname);
                                }
                            }
                        }
                    }
                    scopes.push(paramScope);
                    out.append(line).append("\n");
                    out.append("        KsTracer.step(").append(origLine).append(", \"CALL\"")
                        .append(buildJavaVarArgs(scopes)).append(");\n");
                    continue;
                }
                classBraceDepth += countBraces(trimmed);
                out.append(line).append("\n");
                continue;
            }

            if (inMethod) {
                // Skip comments or blank lines
                if (trimmed.isEmpty() || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
                    out.append(line).append("\n");
                    continue;
                }

                // Handle brace-less single-line `if (...) return ...;` safely
                if (trimmed.matches("^if\\s*\\(.*\\)\\s+return\\b.*;$")) {
                    int retIdx = trimmed.indexOf("return");
                    String condPart = trimmed.substring(0, retIdx);
                    String retPart = trimmed.substring(retIdx);
                    out.append("        ").append(condPart).append(" { KsTracer.step(")
                        .append(origLine).append(", \"RETURN\"").append(buildJavaVarArgs(scopes))
                        .append("); ").append(retPart).append(" }\n");
                    continue;
                }

                // Handle standalone return statement
                if (trimmed.startsWith("return ") || trimmed.equals("return;")) {
                    out.append("        KsTracer.step(").append(origLine).append(", \"RETURN\"")
                        .append(buildJavaVarArgs(scopes)).append(");\n");
                    out.append(line).append("\n");
                    continue;
                }

                int openCount = countChar(trimmed, '{');
                int closeCount = countChar(trimmed, '}');

                // Pop scopes for leading closing braces
                if (trimmed.startsWith("}")) {
                    for (int c = 0; c < closeCount; c++) {
                        if (!scopes.isEmpty()) scopes.pop();
                    }
                    classBraceDepth += (openCount - closeCount);
                    if (openCount > 0) {
                        scopes.push(new ArrayList<>());
                    }
                    out.append(line).append("\n");
                    if (classBraceDepth <= methodStartDepth) {
                        inMethod = false;
                        scopes.clear();
                    }
                    continue;
                }

                // Detect loop / block declarations
                Matcher fm = forInitVar.matcher(trimmed);
                String loopVar = fm.find() ? fm.group(1) : null;

                // Track local variable declared on this line (single declaration without comma-splitting ambiguity)
                String declaredVar = null;
                if (!trimmed.startsWith("for") && !trimmed.contains(",")) {
                    Matcher vm = varDecl.matcher(trimmed);
                    if (vm.find()) {
                        String candidate = vm.group(1);
                        if (!isJavaKeyword(candidate)) {
                            declaredVar = candidate;
                        }
                    }
                }

                out.append(line).append("\n");

                if (openCount > closeCount) {
                    for (int o = 0; o < (openCount - closeCount); o++) {
                        List<String> newScope = new ArrayList<>();
                        if (o == 0 && loopVar != null) {
                            newScope.add(loopVar);
                        }
                        scopes.push(newScope);
                    }
                } else if (closeCount > openCount) {
                    for (int c = 0; c < (closeCount - openCount); c++) {
                        if (!scopes.isEmpty()) scopes.pop();
                    }
                } else if (declaredVar != null && !scopes.isEmpty()) {
                    if (!scopes.peek().contains(declaredVar)) {
                        scopes.peek().add(declaredVar);
                    }
                }

                classBraceDepth += (openCount - closeCount);
                if (classBraceDepth <= methodStartDepth) {
                    inMethod = false;
                    scopes.clear();
                    continue;
                }

                // Emit trace step after safe executable lines (declarations, assignments, method calls, loop entry)
                boolean safeToTraceAfter =
                    (trimmed.endsWith(";") && !trimmed.startsWith("break") && !trimmed.startsWith("continue")
                        && !trimmed.startsWith("throw") && !trimmed.startsWith("case ") && !trimmed.startsWith("default:"))
                    || (trimmed.endsWith("{") && (trimmed.startsWith("for") || trimmed.startsWith("while")
                        || trimmed.startsWith("if") || trimmed.startsWith("else")));

                if (safeToTraceAfter && !scopes.isEmpty()) {
                    out.append("        KsTracer.step(").append(origLine).append(", \"LINE\"")
                        .append(buildJavaVarArgs(scopes)).append(");\n");
                }
            } else {
                out.append(line).append("\n");
            }
        }
        return out.toString();
    }

    private String buildJavaVarArgs(Deque<List<String>> scopes) {
        LinkedHashSet<String> all = new LinkedHashSet<>();
        List<List<String>> ordered = new ArrayList<>(scopes);
        Collections.reverse(ordered);
        for (List<String> sc : ordered) {
            all.addAll(sc);
        }
        StringBuilder sb = new StringBuilder();
        for (String name : all) {
            sb.append(", \"").append(name).append("\", ").append(name);
        }
        return sb.toString();
    }

    private String buildJavaTraceHarness(String userImports, String userClassCode, String className, String b64Input) {
        return "import java.util.*;\n" +
            "import java.util.regex.*;\n" +
            "import java.util.stream.*;\n" +
            "import java.lang.reflect.*;\n" +
            "import java.io.*;\n" +
            "import java.nio.charset.StandardCharsets;\n" +
            userImports + "\n" +
            "class KsTracer {\n" +
            "    static final int MAX_STEPS = " + MAX_TRACE_STEPS + ";\n" +
            "    static final List<String> STEP_JSONS = new ArrayList<>();\n" +
            "    static Map<String, String> prevVars = new LinkedHashMap<>();\n" +
            "    static ByteArrayOutputStream stdoutCapture = new ByteArrayOutputStream();\n" +
            "    public static void reset() { STEP_JSONS.clear(); prevVars.clear(); stdoutCapture.reset(); }\n" +
            "    public static void step(int lineNo, String event, Object... kv) {\n" +
            "        if (STEP_JSONS.size() >= MAX_STEPS) return;\n" +
            "        Map<String, String> cur = new LinkedHashMap<>();\n" +
            "        for (int i = 0; i + 1 < kv.length; i += 2) {\n" +
            "            String k = String.valueOf(kv[i]);\n" +
            "            cur.put(k, toJsonValue(kv[i + 1], 0));\n" +
            "        }\n" +
            "        List<String> changed = new ArrayList<>();\n" +
            "        for (Map.Entry<String, String> e : cur.entrySet()) {\n" +
            "            if (!e.getValue().equals(prevVars.get(e.getKey()))) changed.add(e.getKey());\n" +
            "        }\n" +
            "        StringBuilder sb = new StringBuilder();\n" +
            "        sb.append(\"{\\\"stepIndex\\\":\").append(STEP_JSONS.size());\n" +
            "        sb.append(\",\\\"lineNumber\\\":\").append(lineNo);\n" +
            "        sb.append(\",\\\"event\\\":\").append(quote(event));\n" +
            "        sb.append(\",\\\"variables\\\":{\");\n" +
            "        int idx = 0;\n" +
            "        for (Map.Entry<String, String> e : cur.entrySet()) {\n" +
            "            if (idx++ > 0) sb.append(',');\n" +
            "            sb.append(quote(e.getKey())).append(':').append(e.getValue());\n" +
            "        }\n" +
            "        sb.append(\"},\\\"changedVariables\\\":[\");\n" +
            "        for (int i = 0; i < changed.size(); i++) {\n" +
            "            if (i > 0) sb.append(',');\n" +
            "            sb.append(quote(changed.get(i)));\n" +
            "        }\n" +
            "        sb.append(\"],\\\"stdout\\\":\").append(quote(stdoutCapture.toString()));\n" +
            "        sb.append('}');\n" +
            "        STEP_JSONS.add(sb.toString());\n" +
            "        prevVars = cur;\n" +
            "    }\n" +
            "    static String toJsonValue(Object v, int depth) {\n" +
            "        if (v == null) return \"null\";\n" +
            "        if (depth > 3) return quote(String.valueOf(v));\n" +
            "        if (v instanceof Boolean || v instanceof Integer || v instanceof Long || v instanceof Double || v instanceof Float || v instanceof Short || v instanceof Byte) {\n" +
            "            return String.valueOf(v);\n" +
            "        }\n" +
            "        if (v instanceof Character || v instanceof String || v instanceof CharSequence) {\n" +
            "            String s = v.toString();\n" +
            "            return quote(s.length() > 120 ? s.substring(0, 117) + \"...\" : s);\n" +
            "        }\n" +
            "        if (v.getClass().isArray()) {\n" +
            "            int len = Math.min(Array.getLength(v), 40);\n" +
            "            StringBuilder sb = new StringBuilder(\"[\");\n" +
            "            for (int i = 0; i < len; i++) {\n" +
            "                if (i > 0) sb.append(',');\n" +
            "                sb.append(toJsonValue(Array.get(v, i), depth + 1));\n" +
            "            }\n" +
            "            return sb.append(']').toString();\n" +
            "        }\n" +
            "        if (v instanceof Map<?, ?> map) {\n" +
            "            StringBuilder sb = new StringBuilder(\"{\");\n" +
            "            int c = 0;\n" +
            "            for (Map.Entry<?, ?> e : map.entrySet()) {\n" +
            "                if (c++ >= 30) break;\n" +
            "                if (c > 1) sb.append(',');\n" +
            "                sb.append(quote(String.valueOf(e.getKey()))).append(':').append(toJsonValue(e.getValue(), depth + 1));\n" +
            "            }\n" +
            "            return sb.append('}').toString();\n" +
            "        }\n" +
            "        if (v instanceof Collection<?> col) {\n" +
            "            StringBuilder sb = new StringBuilder(\"[\");\n" +
            "            int c = 0;\n" +
            "            for (Object item : col) {\n" +
            "                if (c++ >= 40) break;\n" +
            "                if (c > 1) sb.append(',');\n" +
            "                sb.append(toJsonValue(item, depth + 1));\n" +
            "            }\n" +
            "            return sb.append(']').toString();\n" +
            "        }\n" +
            "        return quote(String.valueOf(v));\n" +
            "    }\n" +
            "    static String quote(String s) {\n" +
            "        if (s == null) return \"null\";\n" +
            "        StringBuilder sb = new StringBuilder(\"\\\"\");\n" +
            "        for (int i = 0; i < s.length(); i++) {\n" +
            "            char ch = s.charAt(i);\n" +
            "            switch (ch) {\n" +
            "                case '\"' -> sb.append(\"\\\\\\\"\");\n" +
            "                case '\\\\' -> sb.append(\"\\\\\\\\\");\n" +
            "                case '\\n' -> sb.append(\"\\\\n\");\n" +
            "                case '\\r' -> sb.append(\"\\\\r\");\n" +
            "                case '\\t' -> sb.append(\"\\\\t\");\n" +
            "                default -> { if (ch < 32) sb.append(' '); else sb.append(ch); }\n" +
            "            }\n" +
            "        }\n" +
            "        return sb.append('\"').toString();\n" +
            "    }\n" +
            "}\n\n" +
            userClassCode + "\n\n" +
            "public class KsTraceMain {\n" +
            "    public static void main(String[] args) {\n" +
            "        System.out.println(\"" + TRACE_MARKER + "\" + runAndReturnJson());\n" +
            "    }\n" +
            "    public static String runAndReturnJson() {\n" +
            "        KsTracer.reset();\n" +
            "        PrintStream origOut = System.out;\n" +
            "        String actualOutput = \"\";\n" +
            "        String returnValJson = \"null\";\n" +
            "        String errorMsg = null;\n" +
            "        try {\n" +
            "            System.setOut(new PrintStream(KsTracer.stdoutCapture, true, StandardCharsets.UTF_8));\n" +
            "            String raw = new String(Base64.getDecoder().decode(\"" + b64Input + "\"), StandardCharsets.UTF_8);\n" +
            "            List<String> values = parseInputValues(raw);\n" +
            "            Class<?> solClass = " + className + ".class;\n" +
            "            Object instance = solClass.getDeclaredConstructor().newInstance();\n" +
            "            Method target = null;\n" +
            "            for (Method m : solClass.getDeclaredMethods()) {\n" +
            "                if (Modifier.isPublic(m.getModifiers()) && !m.getName().equals(\"main\")) { target = m; break; }\n" +
            "            }\n" +
            "            if (target == null) {\n" +
            "                for (Method m : solClass.getDeclaredMethods()) {\n" +
            "                    if (!m.getName().equals(\"main\") && !m.isSynthetic()) { target = m; break; }\n" +
            "                }\n" +
            "            }\n" +
            "            if (target != null) {\n" +
            "                target.setAccessible(true);\n" +
            "                Class<?>[] paramTypes = target.getParameterTypes();\n" +
            "                Object[] args = new Object[paramTypes.length];\n" +
            "                for (int i = 0; i < paramTypes.length; i++) {\n" +
            "                    String val = i < values.size() ? values.get(i) : \"\";\n" +
            "                    args[i] = convertArg(val, paramTypes[i]);\n" +
            "                }\n" +
            "                Object res = target.invoke(instance, args);\n" +
            "                actualOutput = formatResult(res);\n" +
            "                returnValJson = KsTracer.toJsonValue(res, 0);\n" +
            "            }\n" +
            "        } catch (Throwable t) {\n" +
            "            Throwable cause = (t instanceof InvocationTargetException && t.getCause() != null) ? t.getCause() : t;\n" +
            "            errorMsg = cause.getClass().getSimpleName() + \": \" + cause.getMessage();\n" +
            "        } finally {\n" +
            "            System.setOut(origOut);\n" +
            "        }\n" +
            "        StringBuilder sb = new StringBuilder();\n" +
            "        sb.append(\"{\\\"actualOutput\\\":\").append(KsTracer.quote(actualOutput));\n" +
            "        sb.append(\",\\\"returnValue\\\":\").append(returnValJson);\n" +
            "        sb.append(\",\\\"userStdout\\\":\").append(KsTracer.quote(KsTracer.stdoutCapture.toString()));\n" +
            "        sb.append(\",\\\"error\\\":\").append(errorMsg == null ? \"null\" : KsTracer.quote(errorMsg));\n" +
            "        sb.append(\",\\\"steps\\\":[\");\n" +
            "        for (int i = 0; i < KsTracer.STEP_JSONS.size(); i++) {\n" +
            "            if (i > 0) sb.append(',');\n" +
            "            sb.append(KsTracer.STEP_JSONS.get(i));\n" +
            "        }\n" +
            "        sb.append(\"]}\");\n" +
            "        return sb.toString();\n" +
            "    }\n" +
            "    private static List<String> parseInputValues(String raw) {\n" +
            "        List<String> values = new ArrayList<>();\n" +
            "        if (raw == null || raw.isBlank()) return values;\n" +
            "        List<String> parts = new ArrayList<>();\n" +
            "        StringBuilder cur = new StringBuilder();\n" +
            "        int depth = 0; boolean inStr = false;\n" +
            "        for (int i = 0; i < raw.length(); i++) {\n" +
            "            char c = raw.charAt(i);\n" +
            "            if (c == '\"' && (i == 0 || raw.charAt(i - 1) != '\\\\')) { inStr = !inStr; cur.append(c); }\n" +
            "            else if (!inStr && (c == '[' || c == '{' || c == '(')) { depth++; cur.append(c); }\n" +
            "            else if (!inStr && (c == ']' || c == '}' || c == ')')) { depth = Math.max(0, depth - 1); cur.append(c); }\n" +
            "            else if (!inStr && depth == 0 && (c == ',' || c == ';' || c == '\\n')) {\n" +
            "                if (cur.length() > 0) { parts.add(cur.toString().trim()); cur.setLength(0); }\n" +
            "            } else { cur.append(c); }\n" +
            "        }\n" +
            "        if (cur.length() > 0) parts.add(cur.toString().trim());\n" +
            "        for (String part : parts) {\n" +
            "            int eq = part.indexOf('=');\n" +
            "            values.add(eq >= 0 ? part.substring(eq + 1).trim() : part.trim());\n" +
            "        }\n" +
            "        return values;\n" +
            "    }\n" +
            "    private static Object convertArg(String val, Class<?> type) {\n" +
            "        val = val == null ? \"\" : val.trim();\n" +
            "        if (type == int.class || type == Integer.class) return val.isEmpty() ? 0 : Integer.parseInt(val);\n" +
            "        if (type == long.class || type == Long.class) return val.isEmpty() ? 0L : Long.parseLong(val);\n" +
            "        if (type == double.class || type == Double.class) return val.isEmpty() ? 0.0 : Double.parseDouble(val);\n" +
            "        if (type == boolean.class || type == Boolean.class) return Boolean.parseBoolean(val);\n" +
            "        if (type == String.class) return val.replaceAll(\"^\\\"|\\\"$|^'|'$\", \"\");\n" +
            "        if (type == int[].class) {\n" +
            "            String inner = val.replaceAll(\"^\\\\[|\\\\]$\", \"\").trim();\n" +
            "            if (inner.isEmpty()) return new int[0];\n" +
            "            String[] items = inner.split(\",\");\n" +
            "            int[] arr = new int[items.length];\n" +
            "            for (int i = 0; i < items.length; i++) arr[i] = Integer.parseInt(items[i].trim());\n" +
            "            return arr;\n" +
            "        }\n" +
            "        if (type == String[].class) {\n" +
            "            String inner = val.replaceAll(\"^\\\\[|\\\\]$\", \"\").trim();\n" +
            "            if (inner.isEmpty()) return new String[0];\n" +
            "            String[] items = inner.split(\",\");\n" +
            "            String[] arr = new String[items.length];\n" +
            "            for (int i = 0; i < items.length; i++) arr[i] = items[i].trim().replaceAll(\"^\\\"|\\\"$|^'|'$\", \"\");\n" +
            "            return arr;\n" +
            "        }\n" +
            "        if (type == char[].class) {\n" +
            "            String inner = val.replaceAll(\"^\\\\[|\\\\]$\", \"\").trim();\n" +
            "            if (inner.isEmpty()) return new char[0];\n" +
            "            String[] items = inner.split(\",\");\n" +
            "            char[] arr = new char[items.length];\n" +
            "            for (int i = 0; i < items.length; i++) {\n" +
            "                String s = items[i].trim().replaceAll(\"^\\\"|\\\"$|^'|'$\", \"\");\n" +
            "                arr[i] = s.isEmpty() ? ' ' : s.charAt(0);\n" +
            "            }\n" +
            "            return arr;\n" +
            "        }\n" +
            "        if (type == int[][].class) {\n" +
            "            String inner = val.replaceAll(\"^\\\\[|\\\\]$\", \"\").trim();\n" +
            "            if (inner.isEmpty()) return new int[0][0];\n" +
            "            List<int[]> rows = new ArrayList<>();\n" +
            "            Matcher m = java.util.regex.Pattern.compile(\"\\\\[[^\\\\]]*\\\\]\").matcher(inner);\n" +
            "            while (m.find()) rows.add((int[]) convertArg(m.group(), int[].class));\n" +
            "            return rows.toArray(new int[0][]);\n" +
            "        }\n" +
            "        if (List.class.isAssignableFrom(type)) {\n" +
            "            String inner = val.replaceAll(\"^\\\\[|\\\\]$\", \"\").trim();\n" +
            "            List<Object> list = new ArrayList<>();\n" +
            "            if (!inner.isEmpty()) {\n" +
            "                for (String item : inner.split(\",\")) {\n" +
            "                    String t = item.trim();\n" +
            "                    if (t.matches(\"-?\\\\d+\")) list.add(Integer.parseInt(t));\n" +
            "                    else list.add(t.replaceAll(\"^\\\"|\\\"$|^'|'$\", \"\"));\n" +
            "                }\n" +
            "            }\n" +
            "            return list;\n" +
            "        }\n" +
            "        return null;\n" +
            "    }\n" +
            "    private static String formatResult(Object res) {\n" +
            "        if (res == null) return \"null\";\n" +
            "        if (res instanceof int[] a) return Arrays.toString(a).replace(\", \", \",\");\n" +
            "        if (res instanceof long[] a) return Arrays.toString(a).replace(\", \", \",\");\n" +
            "        if (res instanceof char[] a) return Arrays.toString(a).replace(\", \", \",\");\n" +
            "        if (res instanceof Object[] a) return Arrays.deepToString(a).replace(\", \", \",\");\n" +
            "        return String.valueOf(res);\n" +
            "    }\n" +
            "}\n";
    }

    // =========================================================================
    // 4. FALLBACK (C++ or offline compiler fallback)
    // =========================================================================
    private TraceCodeResponse traceFallback(String language, String sourceCode, List<String> codeLines, String input, long startMs) {
        List<TraceStepDto> steps = new ArrayList<>();
        Map<String, Object> parsedInputVars = parseSimpleInputToMap(input);
        int stepIdx = 0;
        for (int i = 0; i < codeLines.size() && stepIdx < 30; i++) {
            String trimmed = codeLines.get(i).trim();
            if (trimmed.isEmpty() || trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.equals("{") || trimmed.equals("}")) {
                continue;
            }
            steps.add(new TraceStepDto(
                stepIdx++,
                i + 1,
                codeLines.get(i),
                stepIdx == 1 ? "CALL" : (trimmed.startsWith("return") ? "RETURN" : "LINE"),
                "Executing your submitted code: " + trimmed,
                parsedInputVars,
                List.of(),
                null,
                ""
            ));
        }
        return new TraceCodeResponse(
            true,
            language + "_STATIC_TRACE",
            language,
            codeLines,
            "",
            "",
            System.currentTimeMillis() - startMs,
            null,
            steps
        );
    }

    // =========================================================================
    // HELPERS
    // =========================================================================
    private TraceCodeResponse parseTraceProcessOutput(
        String mode,
        String language,
        List<String> codeLines,
        ProcessResult pr,
        long startMs
    ) throws Exception {
        if (pr.timedOut()) {
            return new TraceCodeResponse(
                false, "TIMEOUT", language, codeLines, "", "",
                System.currentTimeMillis() - startMs,
                "Execution trace timed out after " + TRACE_TIMEOUT_MS + "ms",
                List.of()
            );
        }
        int idx = pr.stdout().lastIndexOf(TRACE_MARKER);
        if (idx < 0) {
            String err = (pr.stderr() != null && !pr.stderr().isBlank()) ? pr.stderr().trim() : "Trace runner produced no trace payload";
            return new TraceCodeResponse(
                false, mode, language, codeLines, "", "",
                System.currentTimeMillis() - startMs, err, List.of()
            );
        }
        String jsonStr = pr.stdout().substring(idx + TRACE_MARKER.length()).trim();
        return buildResponseFromJson(mode, language, codeLines, jsonStr, startMs);
    }

    private TraceCodeResponse buildResponseFromJson(
        String mode,
        String language,
        List<String> codeLines,
        String jsonStr,
        long startMs
    ) throws Exception {
        JsonNode root = objectMapper.readTree(jsonStr);
        String actualOutput = root.path("actualOutput").asText("");
        String userStdout = root.path("userStdout").asText("");
        String error = root.path("error").isNull() ? null : root.path("error").asText(null);
        Object topLevelReturn = root.has("returnValue") && !root.path("returnValue").isNull()
            ? objectMapper.convertValue(root.path("returnValue"), Object.class)
            : null;

        List<TraceStepDto> steps = new ArrayList<>();
        JsonNode stepsNode = root.path("steps");
        if (stepsNode.isArray()) {
            for (JsonNode s : stepsNode) {
                int stepIndex = s.path("stepIndex").asInt(steps.size());
                int lineNo = s.path("lineNumber").asInt(1);
                String codeLine = s.has("codeLine") && !s.path("codeLine").asText("").isEmpty()
                    ? s.path("codeLine").asText()
                    : (lineNo >= 1 && lineNo <= codeLines.size() ? codeLines.get(lineNo - 1) : "");
                String event = s.path("event").asText("LINE");
                Map<String, Object> vars = s.has("variables") && s.path("variables").isObject()
                    ? objectMapper.convertValue(s.path("variables"), new TypeReference<LinkedHashMap<String, Object>>() {})
                    : new LinkedHashMap<>();
                List<String> changed = new ArrayList<>();
                if (s.has("changedVariables") && s.path("changedVariables").isArray()) {
                    for (JsonNode c : s.path("changedVariables")) {
                        changed.add(c.asText());
                    }
                }
                Object retVal = s.has("returnValue") && !s.path("returnValue").isNull()
                    ? objectMapper.convertValue(s.path("returnValue"), Object.class)
                    : ("RETURN".equals(event) ? topLevelReturn : null);
                String desc = s.has("description") && !s.path("description").asText("").isEmpty()
                    ? s.path("description").asText()
                    : buildDescription(event, codeLine, changed, retVal, actualOutput);

                steps.add(new TraceStepDto(
                    stepIndex,
                    lineNo,
                    codeLine,
                    event,
                    desc,
                    vars,
                    changed,
                    retVal,
                    s.path("stdout").asText("")
                ));
            }
        }

        // If Java uninstrumented fallback produced actualOutput with 0 steps, synthesize entry + return step from user's code
        if (steps.isEmpty() && error == null && !actualOutput.isBlank()) {
            int firstLine = 1;
            int retLine = codeLines.size();
            for (int i = 0; i < codeLines.size(); i++) {
                String t = codeLines.get(i).trim();
                if (t.contains("(") && t.endsWith("{") && !t.startsWith("class")) {
                    firstLine = i + 1;
                    break;
                }
            }
            for (int i = codeLines.size() - 1; i >= 0; i--) {
                if (codeLines.get(i).trim().startsWith("return")) {
                    retLine = i + 1;
                    break;
                }
            }
            steps.add(new TraceStepDto(
                0, firstLine, codeLines.get(firstLine - 1), "CALL",
                "Executed your submitted " + language + " solution",
                Map.of(), List.of(), null, ""
            ));
            steps.add(new TraceStepDto(
                1, retLine, codeLines.get(retLine - 1), "RETURN",
                "Returned " + actualOutput,
                Map.of("result", topLevelReturn != null ? topLevelReturn : actualOutput),
                List.of("result"),
                topLevelReturn != null ? topLevelReturn : actualOutput,
                userStdout
            ));
        }

        return new TraceCodeResponse(
            error == null,
            mode,
            language,
            codeLines,
            actualOutput,
            userStdout,
            System.currentTimeMillis() - startMs,
            error,
            steps
        );
    }

    private String buildDescription(String event, String codeLine, List<String> changed, Object retVal, String actualOutput) {
        if ("CALL".equals(event)) {
            return "Entered function: " + codeLine.trim();
        }
        if ("RETURN".equals(event)) {
            return "Returning " + (retVal != null ? retVal : actualOutput);
        }
        if (!changed.isEmpty()) {
            return "Updated " + String.join(", ", changed) + " on `" + codeLine.trim() + "`";
        }
        return "Executed `" + codeLine.trim() + "`";
    }

    private Map<String, Object> parseSimpleInputToMap(String raw) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (raw == null || raw.isBlank()) return out;
        String[] parts = raw.split(",\\s*(?=[a-zA-Z_][a-zA-Z0-9_]*\\s*=)");
        for (String p : parts) {
            int eq = p.indexOf('=');
            if (eq > 0) {
                String k = p.substring(0, eq).trim();
                String v = p.substring(eq + 1).trim();
                try {
                    out.put(k, objectMapper.readValue(v, Object.class));
                } catch (Exception ignored) {
                    out.put(k, v);
                }
            }
        }
        return out;
    }

    private record ProcessResult(int exitCode, String stdout, String stderr, boolean timedOut) {}

    private ProcessResult runCommand(List<String> cmd, Path workDir) throws Exception {
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(workDir.toFile());
        sanitizeEnvironment(pb);
        Process process = pb.start();

        StringBuilder stdout = new StringBuilder();
        StringBuilder stderr = new StringBuilder();

        Thread tOut = new Thread(() -> readStream(process.getInputStream(), stdout));
        Thread tErr = new Thread(() -> readStream(process.getErrorStream(), stderr));
        tOut.setDaemon(true);
        tErr.setDaemon(true);
        tOut.start();
        tErr.start();

        boolean finished = process.waitFor(TRACE_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        if (!finished) {
            process.descendants().forEach(ProcessHandle::destroyForcibly);
            process.destroyForcibly();
            return new ProcessResult(-1, stdout.toString(), stderr.toString(), true);
        }
        tOut.join(1000);
        tErr.join(1000);
        return new ProcessResult(process.exitValue(), stdout.toString(), stderr.toString(), false);
    }

    private void sanitizeEnvironment(ProcessBuilder pb) {
        Map<String, String> env = pb.environment();
        String path = env.get("PATH");
        String javaHome = env.get("JAVA_HOME");
        env.clear();
        if (path != null) env.put("PATH", path);
        if (javaHome != null) env.put("JAVA_HOME", javaHome);
        env.put("TMPDIR", "/tmp");
        env.put("LC_ALL", "en_US.UTF-8");
        env.put("LANG", "en_US.UTF-8");
    }

    private String resolveJavaTool(String toolName) {
        String javaHomeProp = System.getProperty("java.home");
        if (javaHomeProp != null && !javaHomeProp.isBlank()) {
            Path candidate = Path.of(javaHomeProp, "bin", toolName);
            if (Files.isExecutable(candidate)) {
                return candidate.toAbsolutePath().toString();
            }
        }
        return toolName;
    }

    private void readStream(InputStream is, StringBuilder sb) {
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (sb.length() < 262144) {
                    sb.append(line).append("\n");
                }
            }
        } catch (IOException ignored) {}
    }

    private String resolveCommand(String primary, String fallback) {
        String key = primary + "|" + fallback;
        return resolvedCommandCache.computeIfAbsent(key, k -> {
            try {
                Process p = new ProcessBuilder(primary, "--version").start();
                if (p.waitFor(2, TimeUnit.SECONDS) && p.exitValue() == 0) {
                    return primary;
                }
            } catch (Exception ignored) {}
            return fallback;
        });
    }

    private int countBraces(String line) {
        return countChar(line, '{') - countChar(line, '}');
    }

    private int countChar(String line, char target) {
        int count = 0;
        boolean inStr = false;
        boolean inChar = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"' && !inChar && (i == 0 || line.charAt(i - 1) != '\\')) inStr = !inStr;
            else if (c == '\'' && !inStr && (i == 0 || line.charAt(i - 1) != '\\')) inChar = !inChar;
            else if (!inStr && !inChar && c == target) count++;
        }
        return count;
    }

    private boolean isJavaKeyword(String s) {
        return Set.of("return", "new", "if", "else", "for", "while", "switch", "case", "break", "continue", "class", "void", "null", "true", "false").contains(s);
    }

    private void deleteQuietly(Path dir) {
        try (var stream = Files.walk(dir)) {
            stream.sorted(Comparator.reverseOrder()).map(Path::toFile).forEach(File::delete);
        } catch (IOException ignored) {}
    }
}
