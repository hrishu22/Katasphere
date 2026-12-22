package com.katasphere.execution;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class CodeHarnessGenerator {

    public record ParsedOutput(String actualOutput, String userStdout) {}

    private static final Pattern PYTHON_FUNC_PATTERN = Pattern.compile("def\\s+([a-zA-Z0-9_]+)\\s*\\(");
    private static final Pattern JS_FUNC_PATTERN = Pattern.compile("function\\s+([a-zA-Z0-9_]+)\\s*\\(");
    public static final String RET_DELIMITER = "__KATASPHERE_RET__:";

    /**
     * Prepares an executable harness wrapping the user's solution function and driving the test case input.
     */
    public String generateHarness(String language, String sourceCode, String input) {
        if (language == null) language = "PYTHON";
        language = language.toUpperCase();

        switch (language) {
            case "PYTHON":
                return generatePythonHarness(sourceCode, input);
            case "JAVASCRIPT":
                return generateJavaScriptHarness(sourceCode, input);
            case "JAVA":
                return generateJavaHarness(sourceCode, input);
            case "CPP":
                return generateCppHarness(sourceCode, input);
            default:
                return sourceCode;
        }
    }

    private String generatePythonHarness(String sourceCode, String input) {
        String cleanInput = input != null ? input.trim() : "";
        String b64Input = java.util.Base64.getEncoder().encodeToString(cleanInput.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String funcName = "solution";
        Matcher matcher = PYTHON_FUNC_PATTERN.matcher(sourceCode);
        if (matcher.find()) {
            funcName = matcher.group(1);
        }

        return sourceCode + "\n\n" +
            "if __name__ == '__main__':\n" +
            "    import ast, base64, json, sys, inspect\n" +
            "    raw_input = base64.b64decode('" + b64Input + "').decode('utf-8')\n" +
            "    scope = {}\n" +
            "    def _ks_parse_input(raw_str):\n" +
            "        out = {}\n" +
            "        if not raw_str.strip():\n" +
            "            return out\n" +
            "        tokens, buf, depth, in_str = [], [], 0, None\n" +
            "        for ch in raw_str:\n" +
            "            if in_str:\n" +
            "                buf.append(ch)\n" +
            "                if ch == in_str:\n" +
            "                    in_str = None\n" +
            "            elif ch in ('\"', \"'\"):\n" +
            "                in_str = ch; buf.append(ch)\n" +
            "            elif ch in '([{':\n" +
            "                depth += 1; buf.append(ch)\n" +
            "            elif ch in ')]}':\n" +
            "                depth = max(0, depth - 1); buf.append(ch)\n" +
            "            elif ch in ',;\\n' and depth == 0:\n" +
            "                part = ''.join(buf).strip()\n" +
            "                if part:\n" +
            "                    tokens.append(part)\n" +
            "                buf = []\n" +
            "            else:\n" +
            "                buf.append(ch)\n" +
            "        tail = ''.join(buf).strip()\n" +
            "        if tail:\n" +
            "            tokens.append(tail)\n" +
            "        for idx, tok in enumerate(tokens):\n" +
            "            if '=' in tok:\n" +
            "                k, v = tok.split('=', 1)\n" +
            "                k = k.strip()\n" +
            "                v = v.strip().replace('true', 'True').replace('false', 'False').replace('null', 'None')\n" +
            "                try:\n" +
            "                    out[k] = ast.literal_eval(v)\n" +
            "                except Exception:\n" +
            "                    out[k] = v.strip('\"\\'')\n" +
            "            else:\n" +
            "                v = tok.replace('true', 'True').replace('false', 'False').replace('null', 'None')\n" +
            "                try:\n" +
            "                    out['arg' + str(idx)] = ast.literal_eval(v)\n" +
            "                except Exception:\n" +
            "                    out['arg' + str(idx)] = tok\n" +
            "        return out\n" +
            "    try:\n" +
            "        scope = _ks_parse_input(raw_input)\n" +
            "    except Exception:\n" +
            "        scope = {}\n" +
            "    \n" +
            "    func = globals().get('" + funcName + "')\n" +
            "    if not func:\n" +
            "        for k, v in list(globals().items()):\n" +
            "            if callable(v) and not k.startswith('_') and k not in ['ast', 'base64', 'json', 'sys', 'inspect']:\n" +
            "                func = v\n" +
            "                break\n" +
            "    \n" +
            "    if func:\n" +
            "        try:\n" +
            "            sig = inspect.signature(func)\n" +
            "            args = [scope[p] for p in sig.parameters.keys() if p in scope]\n" +
            "            if len(args) == len(sig.parameters):\n" +
            "                res = func(*args)\n" +
            "            else:\n" +
            "                res = func(*list(scope.values()))\n" +
            "            if isinstance(res, bool):\n" +
            "                print('" + RET_DELIMITER + "' + str(res).lower())\n" +
            "            elif isinstance(res, (list, dict)):\n" +
            "                print('" + RET_DELIMITER + "' + json.dumps(res, separators=(',', ':')))\n" +
            "            else:\n" +
            "                print('" + RET_DELIMITER + "' + str(res))\n" +
            "        except Exception as e:\n" +
            "            sys.stderr.write(str(e))\n" +
            "            sys.exit(1)\n";
    }

    private String generateJavaScriptHarness(String sourceCode, String input) {
        String cleanInput = input != null ? input.trim() : "";
        String b64Input = java.util.Base64.getEncoder().encodeToString(cleanInput.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String funcName = "solution";
        Matcher matcher = JS_FUNC_PATTERN.matcher(sourceCode);
        if (matcher.find()) {
            funcName = matcher.group(1);
        }

        return sourceCode + "\n\n" +
            "(function() {\n" +
            "    const raw = Buffer.from('" + b64Input + "', 'base64').toString('utf8');\n" +
            "    const scope = {};\n" +
            "    try {\n" +
            "        const tokens = [];\n" +
            "        let buf = '', depth = 0, inStr = null;\n" +
            "        for (const ch of raw) {\n" +
            "            if (inStr) {\n" +
            "                buf += ch;\n" +
            "                if (ch === inStr) inStr = null;\n" +
            "            } else if (ch === '\"' || ch === \"'\") {\n" +
            "                inStr = ch; buf += ch;\n" +
            "            } else if ('([{'.includes(ch)) {\n" +
            "                depth++; buf += ch;\n" +
            "            } else if (')]}'.includes(ch)) {\n" +
            "                depth = Math.max(0, depth - 1); buf += ch;\n" +
            "            } else if ((ch === ',' || ch === ';' || ch === '\\n') && depth === 0) {\n" +
            "                if (buf.trim()) tokens.push(buf.trim());\n" +
            "                buf = '';\n" +
            "            } else {\n" +
            "                buf += ch;\n" +
            "            }\n" +
            "        }\n" +
            "        if (buf.trim()) tokens.push(buf.trim());\n" +
            "        tokens.forEach((part, idx) => {\n" +
            "            const eq = part.indexOf('=');\n" +
            "            if (eq > -1) {\n" +
            "                const k = part.substring(0, eq).trim();\n" +
            "                const vStr = part.substring(eq + 1).trim();\n" +
            "                try { scope[k] = JSON.parse(vStr); } catch { scope[k] = vStr.replace(/^['\"]|['\"]$/g, ''); }\n" +
            "            } else {\n" +
            "                try { scope['arg' + idx] = JSON.parse(part); } catch { scope['arg' + idx] = part; }\n" +
            "            }\n" +
            "        });\n" +
            "    } catch(e) {}\n" +
            "    const fn = typeof " + funcName + " === 'function' ? " + funcName + " : null;\n" +
            "    if (fn) {\n" +
            "        try {\n" +
            "            const res = fn.apply(null, Object.values(scope));\n" +
            "            if (typeof res === 'object') {\n" +
            "                console.log('" + RET_DELIMITER + "' + JSON.stringify(res));\n" +
            "            } else {\n" +
            "                console.log('" + RET_DELIMITER + "' + String(res));\n" +
            "            }\n" +
            "        } catch(err) {\n" +
            "            console.error(err);\n" +
            "            process.exit(1);\n" +
            "        }\n" +
            "    }\n" +
            "})();\n";
    }

    private String generateJavaHarness(String sourceCode, String input) {
        String cleanInput = input != null ? input.trim() : "";
        // Base64-encode fallback input to prevent Java Unicode-escape (\u0022) string literal breakout
        String b64Input = java.util.Base64.getEncoder().encodeToString(
            cleanInput.getBytes(java.nio.charset.StandardCharsets.UTF_8)
        );

        StringBuilder userImports = new StringBuilder();
        StringBuilder cleanCode = new StringBuilder();
        for (String line : sourceCode.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.startsWith("package ")) {
                continue;
            }
            if (trimmed.startsWith("import ")) {
                userImports.append(line).append("\n");
            } else {
                cleanCode.append(line).append("\n");
            }
        }

        String className = "Solution";
        Matcher classMatcher = Pattern.compile("(?:public\\s+)?class\\s+([A-Za-z_][A-Za-z0-9_]*)").matcher(cleanCode.toString());
        if (classMatcher.find()) {
            String candidate = classMatcher.group(1);
            if (candidate.matches("^[A-Za-z_][A-Za-z0-9_]*$")) {
                className = candidate;
            }
        }

        String finalUserCode = cleanCode.toString().replaceAll("public\\s+class\\s+" + className + "\\b", "class " + className);

        return "import java.util.*;\n" +
            "import java.util.stream.*;\n" +
            "import java.lang.reflect.*;\n" +
            "import java.math.*;\n" +
            "import java.nio.charset.StandardCharsets;\n" +
            userImports + "\n" +
            "public class KatasphereRunner {\n" +
            "    public static void main(String[] args) {\n" +
            "        try {\n" +
            "            String fallbackInput = new String(Base64.getDecoder().decode(\"" + b64Input + "\"), StandardCharsets.UTF_8);\n" +
            "            String input = args != null && args.length > 0 ? args[0] : fallbackInput;\n" +
            "            Class<?> clazz = Class.forName(\"" + className + "\");\n" +
            "            Object instance = clazz.getDeclaredConstructor().newInstance();\n" +
            "            List<String> raw = extractTokens(input);\n" +
            "            Method targetMethod = null;\n" +
            "            for (Method m : clazz.getDeclaredMethods()) {\n" +
            "                if (Modifier.isPublic(m.getModifiers()) && !Modifier.isStatic(m.getModifiers())) {\n" +
            "                    if (m.getParameterCount() == raw.size()) {\n" +
            "                        targetMethod = m;\n" +
            "                        break;\n" +
            "                    }\n" +
            "                    if (targetMethod == null) targetMethod = m;\n" +
            "                }\n" +
            "            }\n" +
            "            if (targetMethod == null) {\n" +
            "                System.err.println(\"No public solution method found in " + className + "\");\n" +
            "                System.exit(1);\n" +
            "            }\n" +
            "            Class<?>[] paramTypes = targetMethod.getParameterTypes();\n" +
            "            Object[] parsedArgs = new Object[paramTypes.length];\n" +
            "            for (int i = 0; i < paramTypes.length && i < raw.size(); i++) {\n" +
            "                parsedArgs[i] = convert(paramTypes[i], raw.get(i));\n" +
            "            }\n" +
            "            Object res;\n" +
            "            if (targetMethod.getReturnType() == void.class) {\n" +
            "                targetMethod.invoke(instance, parsedArgs);\n" +
            "                res = parsedArgs.length > 0 ? parsedArgs[0] : null;\n" +
            "            } else {\n" +
            "                res = targetMethod.invoke(instance, parsedArgs);\n" +
            "            }\n" +
            "            String strRes;\n" +
            "            if (res == null) strRes = \"null\";\n" +
            "            else if (res instanceof int[]) strRes = Arrays.toString((int[]) res);\n" +
            "            else if (res instanceof long[]) strRes = Arrays.toString((long[]) res);\n" +
            "            else if (res instanceof double[]) strRes = Arrays.toString((double[]) res);\n" +
            "            else if (res instanceof Double) strRes = String.format(Locale.US, \"%.5f\", (Double) res);\n" +
            "            else if (res instanceof boolean[]) strRes = Arrays.toString((boolean[]) res);\n" +
            "            else if (res instanceof char[]) strRes = new String((char[]) res);\n" +
            "            else if (res instanceof int[][]) strRes = Arrays.deepToString((int[][]) res);\n" +
            "            else if (res instanceof Object[]) strRes = Arrays.deepToString((Object[]) res);\n" +
            "            else if (res instanceof Collection) strRes = String.valueOf(res);\n" +
            "            else strRes = String.valueOf(res);\n" +
            "            System.out.println(\"" + RET_DELIMITER + "\" + strRes);\n" +
            "        } catch (Throwable t) {\n" +
            "            Throwable cause = t.getCause() != null ? t.getCause() : t;\n" +
            "            cause.printStackTrace(System.err);\n" +
            "            System.exit(1);\n" +
            "        }\n" +
            "    }\n" +
            "    static List<String> extractTokens(String input) {\n" +
            "        List<String> tokens = new ArrayList<>();\n" +
            "        if (input == null || input.isBlank()) return tokens;\n" +
            "        boolean hasEq = false; boolean inQ = false;\n" +
            "        for (int k = 0; k < input.length(); k++) {\n" +
            "            char ch = input.charAt(k);\n" +
            "            if (ch == '\"') inQ = !inQ;\n" +
            "            else if (ch == '=' && !inQ) { hasEq = true; break; }\n" +
            "        }\n" +
            "        if (hasEq) {\n" +
            "            int len = input.length(); int i = 0;\n" +
            "            while (i < len) {\n" +
            "                int eq = input.indexOf('=', i);\n" +
            "                if (eq == -1) break;\n" +
            "                i = eq + 1;\n" +
            "                while (i < len && Character.isWhitespace(input.charAt(i))) i++;\n" +
            "                int start = i;\n" +
            "                if (i < len && input.charAt(i) == '\"') {\n" +
            "                    i++;\n" +
            "                    while (i < len && input.charAt(i) != '\"') {\n" +
            "                        if (input.charAt(i) == '\\\\' && i + 1 < len) i++;\n" +
            "                        i++;\n" +
            "                    }\n" +
            "                    if (i < len) i++;\n" +
            "                } else if (i < len && input.charAt(i) == '[') {\n" +
            "                    int depth = 1; i++;\n" +
            "                    while (i < len && depth > 0) {\n" +
            "                        if (input.charAt(i) == '[') depth++;\n" +
            "                        else if (input.charAt(i) == ']') depth--;\n" +
            "                        i++;\n" +
            "                    }\n" +
            "                } else {\n" +
            "                    while (i < len && input.charAt(i) != ',') i++;\n" +
            "                }\n" +
            "                tokens.add(input.substring(start, i).trim());\n" +
            "                while (i < len && (input.charAt(i) == ',' || Character.isWhitespace(input.charAt(i)))) i++;\n" +
            "            }\n" +
            "        } else {\n" +
            "            int start = 0; int depth = 0; boolean inQuotes = false;\n" +
            "            for (int i = 0; i < input.length(); i++) {\n" +
            "                char ch = input.charAt(i);\n" +
            "                if (ch == '\"') inQuotes = !inQuotes;\n" +
            "                else if (ch == '[' && !inQuotes) depth++;\n" +
            "                else if (ch == ']' && !inQuotes) depth--;\n" +
            "                else if (ch == ',' && depth == 0 && !inQuotes) {\n" +
            "                    tokens.add(input.substring(start, i).trim());\n" +
            "                    start = i + 1;\n" +
            "                }\n" +
            "            }\n" +
            "            if (start < input.length()) tokens.add(input.substring(start).trim());\n" +
            "        }\n" +
            "        return tokens;\n" +
            "    }\n" +
            "    static Object convert(Class<?> type, String val) {\n" +
            "        val = val.trim();\n" +
            "        if (type == int.class || type == Integer.class) return Integer.parseInt(val);\n" +
            "        if (type == long.class || type == Long.class) return Long.parseLong(val);\n" +
            "        if (type == double.class || type == Double.class) return Double.parseDouble(val);\n" +
            "        if (type == boolean.class || type == Boolean.class) return Boolean.parseBoolean(val);\n" +
            "        if (type == String.class) {\n" +
            "            if (val.startsWith(\"\\\"\") && val.endsWith(\"\\\"\") && val.length() >= 2) {\n" +
            "                return val.substring(1, val.length() - 1);\n" +
            "            }\n" +
            "            return val;\n" +
            "        }\n" +
            "        if (type == int[].class) {\n" +
            "            val = val.replaceAll(\"[\\\\[\\\\]\\\\s]\", \"\");\n" +
            "            if (val.isEmpty()) return new int[0];\n" +
            "            String[] p = val.split(\",\");\n" +
            "            int[] a = new int[p.length];\n" +
            "            for (int k = 0; k < p.length; k++) a[k] = Integer.parseInt(p[k].trim());\n" +
            "            return a;\n" +
            "        }\n" +
            "        if (type == double[].class) {\n" +
            "            val = val.replaceAll(\"[\\\\[\\\\]\\\\s]\", \"\");\n" +
            "            if (val.isEmpty()) return new double[0];\n" +
            "            String[] p = val.split(\",\");\n" +
            "            double[] a = new double[p.length];\n" +
            "            for (int k = 0; k < p.length; k++) a[k] = Double.parseDouble(p[k].trim());\n" +
            "            return a;\n" +
            "        }\n" +
            "        if (type == String[].class) {\n" +
            "            val = val.trim();\n" +
            "            if (val.startsWith(\"[\")) val = val.substring(1);\n" +
            "            if (val.endsWith(\"]\")) val = val.substring(0, val.length() - 1);\n" +
            "            val = val.trim();\n" +
            "            if (val.isEmpty()) return new String[0];\n" +
            "            List<String> items = new ArrayList<>();\n" +
            "            boolean inQuotes = false;\n" +
            "            StringBuilder cur = new StringBuilder();\n" +
            "            for (int k = 0; k < val.length(); k++) {\n" +
            "                char c = val.charAt(k);\n" +
            "                if (c == '\"') inQuotes = !inQuotes;\n" +
            "                else if (c == ',' && !inQuotes) {\n" +
            "                    items.add(cur.toString().trim().replaceAll(\"^\\\"|\\\"$\", \"\"));\n" +
            "                    cur.setLength(0);\n" +
            "                    continue;\n" +
            "                }\n" +
            "                cur.append(c);\n" +
            "            }\n" +
            "            if (cur.length() > 0) items.add(cur.toString().trim().replaceAll(\"^\\\"|\\\"$\", \"\"));\n" +
            "            return items.toArray(new String[0]);\n" +
            "        }\n" +
            "        if (type == int[][].class) {\n" +
            "            val = val.trim();\n" +
            "            if (val.startsWith(\"[\")) val = val.substring(1);\n" +
            "            if (val.endsWith(\"]\")) val = val.substring(0, val.length() - 1);\n" +
            "            val = val.trim();\n" +
            "            if (val.isEmpty()) return new int[0][0];\n" +
            "            List<int[]> rows = new ArrayList<>();\n" +
            "            int depth = 0; int start = -1;\n" +
            "            for (int k = 0; k < val.length(); k++) {\n" +
            "                char c = val.charAt(k);\n" +
            "                if (c == '[') { depth++; if (depth == 1) start = k; }\n" +
            "                else if (c == ']') {\n" +
            "                    depth--;\n" +
            "                    if (depth == 0 && start != -1) {\n" +
            "                        rows.add((int[]) convert(int[].class, val.substring(start, k + 1)));\n" +
            "                        start = -1;\n" +
            "                    }\n" +
            "                }\n" +
            "            }\n" +
            "            return rows.toArray(new int[0][]);\n" +
            "        }\n" +
            "        if (List.class.isAssignableFrom(type)) {\n" +
            "            val = val.trim();\n" +
            "            if (val.startsWith(\"[\")) val = val.substring(1);\n" +
            "            if (val.endsWith(\"]\")) val = val.substring(0, val.length() - 1);\n" +
            "            val = val.trim();\n" +
            "            if (val.isEmpty()) return new ArrayList<>();\n" +
            "            List<Object> list = new ArrayList<>();\n" +
            "            String[] p = val.split(\",\");\n" +
            "            for (String item : p) {\n" +
            "                String s = item.trim();\n" +
            "                try { list.add(Integer.parseInt(s)); } catch (Exception e) { list.add(s.replaceAll(\"^\\\"|\\\"$\", \"\")); }\n" +
            "            }\n" +
            "            return list;\n" +
            "        }\n" +
            "        return val;\n" +
            "    }\n" +
            "}\n\n" +
            finalUserCode;
    }

    private String generateCppHarness(String sourceCode, String input) {
        if (sourceCode.contains("int main(")) {
            return sourceCode;
        }
        return sourceCode;
    }

    /**
     * Splits process stdout into user console output (debug logs) and the function return value.
     */
    public ParsedOutput parseOutput(String rawStdout) {
        if (rawStdout == null || rawStdout.isBlank()) {
            return new ParsedOutput("", null);
        }
        int idx = rawStdout.indexOf(RET_DELIMITER);
        if (idx == -1) {
            return new ParsedOutput("", rawStdout.trim());
        }

        StringBuilder debug = new StringBuilder();
        String actual = "";

        for (String line : rawStdout.split("\\r?\\n")) {
            if (line.contains(RET_DELIMITER)) {
                int pos = line.indexOf(RET_DELIMITER);
                String before = line.substring(0, pos).trim();
                if (!before.isEmpty()) {
                    if (debug.length() > 0) debug.append("\n");
                    debug.append(before);
                }
                actual = line.substring(pos + RET_DELIMITER.length()).trim();
            } else {
                if (debug.length() > 0) debug.append("\n");
                debug.append(line);
            }
        }

        String debugStr = debug.toString().trim();
        return new ParsedOutput(actual, debugStr.isEmpty() ? null : debugStr);
    }

    /**
     * Normalizes output string for deterministic comparison.
     */
    public boolean compareOutputs(String actual, String expected) {
        if (actual == null && expected == null) return true;
        if (actual == null || expected == null) return false;

        String cleanActual = actual;
        if (cleanActual.contains(RET_DELIMITER)) {
            cleanActual = parseOutput(cleanActual).actualOutput();
        }
        String a = normalize(cleanActual);
        String e = normalize(expected);
        return a.equals(e);
    }

    public String normalize(String str) {
        if (str == null) return "";
        String s = str.trim();
        // Lowercase booleans
        if (s.equalsIgnoreCase("true")) return "true";
        if (s.equalsIgnoreCase("false")) return "false";
        // Remove spaces inside arrays e.g. [0, 1] -> [0,1]
        s = s.replaceAll("\\s+", "");
        return s;
    }
}
