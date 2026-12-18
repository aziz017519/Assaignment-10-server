// Parses the PE import table of an exe and reports which imported DLLs are missing.
const fs = require("fs");
const path = require("path");

const file = process.argv[2];
const buf = fs.readFileSync(file);

const peOffset = buf.readUInt32LE(0x3c);
const isPE32Plus = buf.readUInt16LE(peOffset + 4 + 20) === 0x20b;
const optHeaderSize = buf.readUInt16LE(peOffset + 4 + 16);
const sectionsOffset = peOffset + 4 + 20 + optHeaderSize;
const numSections = buf.readUInt16LE(peOffset + 4 + 2);

// Data directories: import table is index 1
const ddOffset = peOffset + 4 + 20 + (isPE32Plus ? 112 : 96);
const importRVA = buf.readUInt32LE(ddOffset + 1 * 8);

function rvaToOffset(rva) {
  for (let i = 0; i < numSections; i++) {
    const s = sectionsOffset + i * 40;
    const va = buf.readUInt32LE(s + 12);
    const rawSize = buf.readUInt32LE(s + 16);
    const rawPtr = buf.readUInt32LE(s + 20);
    const vsize = buf.readUInt32LE(s + 8);
    if (rva >= va && rva < va + Math.max(vsize, rawSize)) return rawPtr + (rva - va);
  }
  return null;
}

const dlls = [];
let off = rvaToOffset(importRVA);
if (off == null) { console.log("no imports"); process.exit(0); }
for (;;) {
  const nameRVA = buf.readUInt32LE(off + 12);
  if (nameRVA === 0) break;
  const no = rvaToOffset(nameRVA);
  const end = buf.indexOf(0, no);
  dlls.push(buf.slice(no, end).toString("ascii"));
  off += 20;
}

const systemDirs = [process.env.SystemRoot + "\\System32", process.env.SystemRoot + "\\SysWOW64"];
const localDir = path.dirname(file);
for (const dll of dlls) {
  const exists =
    systemDirs.some((d) => fs.existsSync(path.join(d, dll))) || fs.existsSync(path.join(localDir, dll));
  if (!exists) console.log("MISSING: " + dll);
}
console.log("checked " + dlls.length + " imports");
