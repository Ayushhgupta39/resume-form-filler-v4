// canon.js shares one global scope with panel.js (via <script> tags) and with
// bg.js (via importScripts). A name declared in both throws
// "Identifier 'x' has already been declared" at load time, which bricks the whole
// extension -- and does not show up in `node --check`, since each file parses fine
// on its own. This test catches it.

const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..");

const topLevel = file => {
  const src = fs.readFileSync(path.join(dir, file), "utf8");
  const names = new Set();
  for (const line of src.split("\n")) {
    // Only column-0 declarations share scope; indented ones are inside a function.
    const m = /^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (m) names.add(m[1]);
    // Destructuring: const { a, b: c } = ...
    const d = /^(?:const|let|var)\s*\{([^}]+)\}\s*=/.exec(line);
    if (d) for (const part of d[1].split(",")) {
      const n = part.includes(":") ? part.split(":")[1] : part;
      const t = n.trim();
      if (t) names.add(t);
    }
  }
  return names;
};

let fail = 0;
const check = (a, b) => {
  const A = topLevel(a), B = topLevel(b);
  const clash = [...A].filter(n => B.has(n));
  if (clash.length) {
    fail++;
    console.log(`  FAIL ${a} + ${b} both declare: ${clash.join(", ")}`);
  } else {
    console.log(`  ok   ${a} + ${b} — no shared top-level names`);
  }
};

console.log("Global scope collisions:");
check("canon.js", "panel.js"); // both load into the side panel's window
check("canon.js", "bg.js");    // importScripts shares the worker global

console.log(fail ? `\n${fail} collision(s) — the extension will fail to load.`
                 : "\nNo collisions.");
process.exit(fail ? 1 : 0);
