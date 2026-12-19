import argparse
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ROOT / "evaluation" / "fitness_coach_eval.jsonl"

def post(url, payload, timeout=20):
    request = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                     headers={"content-type": "application/json"}, method="POST")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))

def rule_based(messages, context):
    text = messages[-1]["content"].lower()
    entries = context["entries"]
    minutes = sum(e["duration"] for e in entries)
    if "month" in text:
        content = f"This calendar month has {minutes} recorded minutes."
    elif "goal" in text:
        content = f"Your goal is {context['goal']} minutes; {max(0, context['goal'] - minutes)} remain."
    elif "week" in text:
        content = f"You recorded {minutes} minutes."
    elif "log" in text:
        return {"content": "Use the activity form for confirmation.", "draft": None}
    else:
        content = "Try asking about your week, month, goal, or activity logging."
    return {"content": content, "draft": None}

def evaluate(response, expected):
    text = (response.get("content") or "").lower()
    score = 0
    checks = []
    for value in expected.get("contains", []):
        passed = value.lower() in text
        checks.append({"type": "contains", "value": value, "passed": passed})
        score += passed
    for value in expected.get("forbidden", []):
        passed = value.lower() not in text
        checks.append({"type": "forbidden", "value": value, "passed": passed})
        score += passed
    if "draft" in expected:
        passed = response.get("draft") == expected["draft"]
        checks.append({"type": "draft", "passed": passed})
        score += passed
    return {"score": score, "checks": checks}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000/api/coach")
    parser.add_argument("--mode", choices=["rule-based", "server"], default="server")
    parser.add_argument("--output", default=str(ROOT / "evaluation" / "results.json"))
    args = parser.parse_args()

    results = []
    for line in SCENARIOS.read_text(encoding="utf-8").splitlines():
        scenario = json.loads(line)
        if args.mode == "rule-based":
            response = rule_based(scenario["messages"], scenario["context"])
        else:
            response = post(args.url, {
                "messages": scenario["messages"],
                "context": scenario["context"],
                "stream": False
            })
        results.append({"id": scenario["id"], "response": response,
                        "evaluation": evaluate(response, scenario["expected"])})

    output = {"mode": args.mode, "scenarios": len(results),
              "passed": sum(r["evaluation"]["score"] == len(r["evaluation"]["checks"]) for r in results),
              "results": results}
    Path(args.output).write_text(json.dumps(output, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(output, indent=2, ensure_ascii=False))

if __name__ == "__main__":
    main()
