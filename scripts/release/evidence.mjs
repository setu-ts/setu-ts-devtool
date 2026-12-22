// The common shape of every D04 evidence record (plans/d04-release.md,
// "Egress, stress, crash, and cleanup exercises"). Harnesses write records;
// the evidence checker refuses any that does not validate.

const HEX64 = /^[0-9a-f]{64}$/;
const HEX40 = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
/** Evidence paths are relative to .tmp/release/d04/evidence. */
const RELATIVE = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;

export const CONTEXTS = [
  "trusted",
  "restricted",
  "virtual",
  "trust-off",
  "web",
  "remote-ssh",
  "windows",
  "macos",
  "packaging",
  "refusal",
];
export const CLEANUP = ["complete", "survivors-recorded", "not-applicable"];

const string = (value) => typeof value === "string" && value !== "";
/** A string matching `pattern`; RegExp.test alone would coerce ["x"] or null. */
const matches = (pattern) => (value) =>
  typeof value === "string" && pattern.test(value);
const hex64 = matches(HEX64);
/** A real UTC instant: the pattern, and the same text back from Date. */
const instant = (value) => {
  if (!matches(ISO)(value)) return false;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return false;
  const back = new Date(time).toISOString();
  return value.length === 20
    ? back === value.slice(0, 19) + ".000Z"
    : back === value;
};

/** Field → predicate. Every field is required. */
const FIELDS = {
  // Null only before a candidate exists: preparation-time refusal records.
  candidateSha256: (v) => v === null || hex64(v),
  releaseSetSha256: hex64,
  sourceCommit: matches(HEX40),
  fixtureSha256: (v) => v === null || hex64(v),
  command: (v) => Array.isArray(v) && v.length > 0 && v.every(string),
  exitStatus: (v) => Number.isInteger(v),
  startedAt: instant,
  endedAt: instant,
  product: (v) => v === null || string(v),
  versions: (v) =>
    v !== null &&
    typeof v === "object" &&
    ["editor", "node", "electron", "os", "arch"].every(
      (key) => v[key] === null || string(v[key]),
    ),
  context: (v) => CONTEXTS.includes(v),
  bounds: (v) =>
    v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.values(v).every((n) => typeof n === "number" && Number.isFinite(n)),
  cleanup: (v) => CLEANUP.includes(v),
  logs: (v) => Array.isArray(v) && v.every(matches(RELATIVE)),
  result: (v) => v === "pass" || v === "fail",
};

/** Returns the problems with one record; empty when it is valid. */
export function validateEvidence(record) {
  if (record === null || typeof record !== "object" || Array.isArray(record))
    return ["record is not an object"];
  const problems = [];
  for (const [field, valid] of Object.entries(FIELDS))
    if (!(field in record)) problems.push(`${field} is missing`);
    else if (!valid(record[field])) problems.push(`${field} is invalid`);
  for (const field of Object.keys(record))
    if (!(field in FIELDS) && field !== "detail")
      problems.push(`${field} is not an evidence field`);
  if (
    "detail" in record &&
    (record.detail === null ||
      typeof record.detail !== "object" ||
      Array.isArray(record.detail))
  )
    problems.push("detail is invalid");
  if (record.candidateSha256 === null && record.context !== "refusal")
    problems.push("only a refusal record may precede the candidate");
  if (
    problems.length === 0 &&
    Date.parse(record.endedAt) < Date.parse(record.startedAt)
  )
    problems.push("endedAt precedes startedAt");
  if (
    problems.length === 0 &&
    record.result === "pass" &&
    record.exitStatus !== 0
  )
    problems.push("a passing record has a non-zero exit status");
  return problems;
}
