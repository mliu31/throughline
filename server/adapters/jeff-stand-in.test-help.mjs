// Stands in for jeff-worker.py in jeff.test.mjs. It speaks the same lines of JSON, and its flags make it misbehave:
//   --protocol 2 --model stand-in --version 1 --prompt p1   who it says it is
//   --silent                                                 says nothing at all
//   --log <file>                                             writes down each passage it is asked about
//   --sure 0.9                                               how sure it is that a passage about a knee is a knee problem
//   --fail <word> | --wrong <word> | --crash <word> | --hang <word>
//                                                            on a passage with that word: an error, too few answers, exit, or no answer
//   --once <file>                                            --hang and --crash happen only while this file does not exist yet
import fs from "node:fs";
import readline from "node:readline";

const args = process.argv.slice(2), flag = (name, value) => { const at = args.indexOf("--" + name); return at < 0 ? value : args[at + 1]; };
const has = (name) => args.includes("--" + name);
const hits = (name, record) => flag(name) !== undefined && record.includes(flag(name));
const once = flag("once"), first = () => {
  if (!once) return true;
  if (fs.existsSync(once)) return false;
  fs.writeFileSync(once, "");
  return true;
};
const say = (line) => process.stdout.write(JSON.stringify(line) + "\n");

if (!has("silent")) say({ hello: "jeff", protocol: Number(flag("protocol", 2)), model: flag("model", "stand-in"), version: flag("version", "1"), prompt: flag("prompt", "p1") });
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const ask = JSON.parse(line);
  if (flag("log")) fs.appendFileSync(flag("log"), ask.record.replaceAll("\n", " ") + "\n");
  if (hits("crash", ask.record) && first()) process.exit(3);
  if (hits("hang", ask.record) && first()) return;
  if (hits("fail", ask.record)) return say({ id: ask.id, error: "could not read " + ask.record });
  const chances = ask.problems.map((name) => name === "knee problem" && /knee/i.test(ask.record) ? Number(flag("sure", 0.9)) : 0.1);
  say({ id: ask.id, chances: hits("wrong", ask.record) ? chances.slice(1) : chances });
});
