"""Jeff, a small model that runs on this computer, says how likely a record is about each health problem.

Throughline starts this file and talks to it in lines of JSON. It never goes online.
  in:  {"id": 1, "record": "...", "problems": ["headaches", "knee problem"]}
  out: {"id": 1, "chances": [0.91, 0.02]}, or {"id": 1, "error": "..."} when one record cannot be read

Once the model is open, its first line says who it is, and the app sends nothing until it has:
  {"hello": "jeff", "protocol": 2, "model": "mstrasser/jeff-base", "version": "<snapshot>", "prompt": "<fingerprint>"}
The app keeps each answer under that model, version and question, so a new one reads everything again.
"""
import copy
import glob
import hashlib
import json
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
# Only answers go to the app. Anything a library prints goes to the error stream.
answers, sys.stdout = sys.stdout, sys.stderr
sys.stdin.reconfigure(encoding="utf-8")

import torch
from jeff_runtime.engine.model import DecisionModel

QUESTION = {
    "type": "choice",
    "instructions": "A patient files their own health records by health problem. One record can belong to several problems or to none. "
    "Does this record belong in the file for the problem named below?",
    "criteria": {
        "yes": "At least part of the record is about this patient's symptoms, injury, tests, treatment or history for this problem, even if the problem is not named",
        "no": "The record is about something else, only rules the problem out, is about another person, or is general information",
    },
}
BATCH = 16
MODEL = "mstrasser/jeff-base"
PROTOCOL = 2
# A change to the question is a change to Jeff: his old answers no longer count.
PROMPT = hashlib.sha256(json.dumps(QUESTION, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def say(line):
    answers.write(json.dumps(line) + "\n")
    answers.flush()


def model_folder():
    home = os.environ.get("HF_HOME") or os.path.expanduser("~/.cache/huggingface")
    base = home + "/hub/models--" + MODEL.replace("/", "--")
    # The revision the download last pointed at comes first, so a newer download is the one that answers.
    newest = []
    if os.path.exists(base + "/refs/main"):
        with open(base + "/refs/main", encoding="utf-8") as ref:
            newest = [base + "/snapshots/" + ref.read().strip()]
    for folder in newest + sorted(glob.glob(base + "/snapshots/*")):
        if os.path.exists(folder + "/decision_config.json"):
            return folder
    sys.exit("The Jeff model is not on this computer.")


def chances(model, record, problems):
    asked = [
        model.prepare([{"state": {"record": record, "problem": name}, "question": QUESTION}], layout="live-last").inputs["input_ids"][0].tolist()
        for name in problems
    ]
    # Every question starts with the same instructions and record, so those are read once.
    shared = 0
    while all(len(ids) > shared + 1 and ids[shared] == asked[0][shared] for ids in asked):
        shared += 1
    # Questions of one length go together, so none needs padding.
    by_length = {}
    for place, ids in enumerate(asked):
        by_length.setdefault(len(ids), []).append(place)
    device, found = next(model.parameters()).device, [0.0] * len(asked)
    with torch.inference_mode():
        read = model.backbone(input_ids=torch.tensor([asked[0][:shared]], device=device), use_cache=True).past_key_values
        for places in by_length.values():
            for start in range(0, len(places), BATCH):
                group = places[start : start + BATCH]
                again = copy.deepcopy(read)
                again.reorder_cache(torch.zeros(len(group), dtype=torch.long, device=device))
                rest = torch.tensor([asked[place][shared:] for place in group], device=device)
                last = model.backbone(input_ids=rest, past_key_values=again, use_cache=True).last_hidden_state[:, -1]
                for place, yes in zip(group, model.readout(last).float()[:, :2].softmax(-1)[:, 0].tolist()):
                    found[place] = round(yes, 4)
    return found


def main():
    folder = model_folder()
    model = DecisionModel(checkpoint=folder)
    model.eval()
    # The snapshot folder is named after the model's revision, so it is the version.
    say({"hello": "jeff", "protocol": PROTOCOL, "model": MODEL, "version": os.path.basename(folder), "prompt": PROMPT})
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            ask = json.loads(line)
        except ValueError:
            continue
        try:
            say({"id": ask["id"], "chances": chances(model, ask["record"], ask["problems"])})
        except Exception as error:  # One record that cannot be read never stops the rest.
            say({"id": ask["id"], "error": str(error)[:200]})


if __name__ == "__main__":
    main()
