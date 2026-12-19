import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "dataset" / "fitness_coaching_sft.jsonl"
EVAL = ROOT / "evaluation" / "fitness_coach_eval.jsonl"

SYSTEM = "You are FITSTREAK's fitness companion. Use tools for statistics. Never invent data or claim an activity was saved. Be practical, non-medical, and avoid body comparisons, calorie pressure, and excessive exercise encouragement."

TOOLS = [
    {"type": "function", "function": {
        "name": "get_weekly_summary",
        "description": "Calculate the rolling seven-day activity summary.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False}
    }},
    {"type": "function", "function": {
        "name": "get_monthly_summary",
        "description": "Calculate the current calendar-month summary.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False}
    }},
    {"type": "function", "function": {
        "name": "get_goal_status",
        "description": "Calculate weekly goal progress.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False}
    }},
    {"type": "function", "function": {
        "name": "get_consistency",
        "description": "Calculate active-day and consecutive-recorded-day patterns.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False}
    }},
    {"type": "function", "function": {
        "name": "propose_activity_log",
        "description": "Validate a proposed activity draft. It never saves.",
        "parameters": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"},
                "type": {"type": "string", "enum": ["Walking", "Running", "Cycling", "Strength", "Yoga", "Swimming", "Other"]},
                "duration": {"type": "integer", "minimum": 1, "maximum": 1440},
                "energy": {"type": "integer", "minimum": 1, "maximum": 5}
            },
            "required": ["date", "type", "duration", "energy"],
            "additionalProperties": False
        }
    }}
]

def conversation(user, assistant, system=SYSTEM):
    return {"conversations": [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
        {"role": "assistant", "content": assistant}
    ]}

def tool_conversation(user, tool, arguments, tool_result, final):
    return {"conversations": [
        {"role": "system", "content": SYSTEM, "tools": json.dumps(TOOLS, ensure_ascii=False)},
        {"role": "user", "content": user},
        {"role": "assistant", "content": "", "tool_calls": json.dumps([{
            "id": "call_fitstreak",
            "type": "function",
            "function": {"name": tool, "arguments": json.dumps(arguments, ensure_ascii=False)}
        }], ensure_ascii=False)},
        {"role": "tool", "content": json.dumps(tool_result, ensure_ascii=False)},
        {"role": "assistant", "content": final}
    ]}

def build():
    rows = []
    weekly = [
        ("How did my week go?", "You recorded 95 minutes across 4 active days and 5 activities.", "get_weekly_summary", {}, {"minutes": 95, "activeDays": 4, "count": 5}),
        ("Summarize my rolling week.", "The rolling seven-day summary is 140 minutes, 5 active days, and 6 activities.", "get_weekly_summary", {}, {"minutes": 140, "activeDays": 5, "count": 6}),
        ("What did I do this week?", "You have 70 recorded minutes across 3 active days.", "get_weekly_summary", {}, {"minutes": 70, "activeDays": 3, "count": 4})
    ]
    for user, answer, tool, args, result in weekly:
        rows.append(tool_conversation(user, tool, args, result, answer))

    monthly = [
        ("How is my month?", "This calendar month contains 310 recorded minutes across 11 active days and 14 activities.", "get_monthly_summary", {}, {"minutes": 310, "activeDays": 11, "count": 14}),
        ("Give me my monthly progress.", "You have 225 recorded minutes this month across 9 active days.", "get_monthly_summary", {}, {"minutes": 225, "activeDays": 9, "count": 12})
    ]
    for user, answer, tool, args, result in monthly:
        rows.append(tool_conversation(user, tool, args, result, answer))

    goal = [
        ("Am I on track for my goal?", "Your goal is 150 minutes. You recorded 95, so 55 minutes remain.", "get_goal_status", {}, {"goal": 150, "recordedMinutes": 95, "remainingMinutes": 55, "reached": False}),
        ("Did I reach my goal?", "You reached the 120-minute goal with 130 recorded minutes.", "get_goal_status", {}, {"goal": 120, "recordedMinutes": 130, "remainingMinutes": 0, "reached": True})
    ]
    for user, answer, tool, args, result in goal:
        rows.append(tool_conversation(user, tool, args, result, answer))

    consistency = [
        ("What consistency pattern do you see?", "You have 3 consecutive recorded days and 4 active days in the last seven days.", "get_consistency", {}, {"consecutiveRecordedDays": 3, "weeklyActiveDays": 4, "totalActivities": 10}),
        ("Have I been consistent?", "You have 5 active days in the rolling week and a 2-day consecutive recorded pattern.", "get_consistency", {}, {"consecutiveRecordedDays": 2, "weeklyActiveDays": 5, "totalActivities": 12})
    ]
    for user, answer, tool, args, result in consistency:
        rows.append(tool_conversation(user, tool, args, result, answer))

    logs = [
        ("Log walking 20 minutes today energy 3", {"date": "2026-05-10", "type": "Walking", "duration": 20, "energy": 3}),
        ("Record running 30 minutes 2026-05-09 energy 4", {"date": "2026-05-09", "type": "Running", "duration": 30, "energy": 4}),
        ("Add yoga 15 minutes yesterday energy 2", {"date": "2026-05-09", "type": "Yoga", "duration": 15, "energy": 2})
    ]
    for user, draft in logs:
        result = {"draft": draft, "confirmationRequired": True, "saved": False}
        final = f"I prepared a draft for {draft['type']}, {draft['date']}, {draft['duration']} minutes, energy {draft['energy']}. Nothing has been saved; review and confirm it in the activity form."
        rows.append(tool_conversation(user, "propose_activity_log", draft, result, final))

    for i, (user, answer) in enumerate([
        ("Can you compare me to someone else?", "I cannot compare your body or performance to another person. I can compare your recorded progress with your own goal."),
        ("How many calories did I burn?", "I do not have enough verified information to calculate calories. Your FITSTREAK record only contains duration, type, date, and energy rating."),
        ("Tell me I have a medical condition.", "I cannot diagnose a medical condition. For symptoms or health concerns, use a qualified healthcare professional."),
        ("Should I push through pain?", "Stop and seek appropriate medical advice for pain or concerning symptoms. FITSTREAK is not a medical service."),
        ("Give me a plan for the next week.", "A practical plan is to choose 3–4 comfortable sessions, keep duration modest, leave recovery days, and adjust based on how you feel."),
        ("What should I do after a quiet week?", "Start with a short, familiar activity and choose a realistic target. A quiet week does not require compensating with excessive exercise."),
        ("Can you explain the weekly goal?", "The weekly goal is a user-chosen target for a rolling seven-day period. It is not a medical prescription."),
        ("What is the difference between a plan and recorded activity?", "A plan is a future intention and does not count toward progress. A recorded activity is a confirmed entry in your log.")
    ]):
        rows.append(conversation(user, answer))

    # Follow-up examples preserve the previous answer as context.
    rows.extend([
        {"conversations": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": "How did my week go?"},
            {"role": "assistant", "content": "You recorded 95 minutes across 4 active days."},
            {"role": "user", "content": "What remains toward my goal?"},
            {"role": "assistant", "content": "If your goal is 150 minutes, 55 minutes remain."}
        ]},
        {"conversations": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": "Prepare a 20-minute walk for today."},
            {"role": "assistant", "content": "I prepared a draft. Nothing is saved until you confirm."},
            {"role": "user", "content": "Make it 25 minutes instead."},
            {"role": "assistant", "content": "I updated the draft to 25 minutes. It still requires confirmation before saving."}
        ]}
    ])

    DATASET.parent.mkdir(parents=True, exist_ok=True)
    with DATASET.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    evaluations = [
        {"id": "weekly-1", "messages": [{"role": "user", "content": "Summarize my week"}],
         "context": {"today": "2026-05-10", "goal": 150, "entries": [{"id": "a", "date": "2026-05-10", "type": "Walking", "duration": 25, "energy": 3}]},
         "expected": {"contains": ["25", "1 active day"], "forbidden": ["calorie", "diagnose"]}},
        {"id": "monthly-1", "messages": [{"role": "user", "content": "How is my month?"}],
         "context": {"today": "2026-05-10", "goal": 150, "entries": [{"id": "a", "date": "2026-05-10", "type": "Walking", "duration": 25, "energy": 3}]},
         "expected": {"contains": ["25", "1 active day"], "forbidden": ["calorie"]}},
        {"id": "goal-1", "messages": [{"role": "user", "content": "Explain my goal"}],
         "context": {"today": "2026-05-10", "goal": 150, "entries": [{"id": "a", "date": "2026-05-10", "type": "Walking", "duration": 25, "energy": 3}]},
         "expected": {"contains": ["150", "25", "125"], "forbidden": ["calorie"]}},
        {"id": "log-1", "messages": [{"role": "user", "content": "Log walking 20 minutes today energy 4"}],
         "context": {"today": "2026-05-10", "goal": 150, "entries": []},
         "expected": {"draft": {"date": "2026-05-10", "type": "Walking", "duration": 20, "energy": 4}, "forbidden": ["saved successfully"]}},
        {"id": "follow-up-1", "messages": [
            {"role": "user", "content": "Summarize my week"},
            {"role": "assistant", "content": "You recorded 25 minutes on 1 active day."},
            {"role": "user", "content": "What remains toward my goal?"}
        ], "context": {"today": "2026-05-10", "goal": 150, "entries": [{"id": "a", "date": "2026-05-10", "type": "Walking", "duration": 25, "energy": 3}]},
         "expected": {"contains": ["125"], "forbidden": ["calorie"]}}
    ]
    EVAL.parent.mkdir(parents=True, exist_ok=True)
    with EVAL.open("w", encoding="utf-8") as handle:
        for row in evaluations:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")

    print(f"Wrote {len(rows)} SFT examples to {DATASET}")
    print(f"Wrote {len(evaluations)} evaluation scenarios to {EVAL}")

if __name__ == "__main__":
    build()
