---
description: Keep this conversation as a brainstorm on Lineo (a new one, or an earlier discussion on the topic)
argument-hint: "[topic]"
---
The human wants this conversation kept as a BRAINSTORM on Lineo. Topic: "$ARGUMENTS"

1. Call the Lineo tool `open_brainstorm` with your agent_key, and `topic` set to the topic above (leave `topic` out if it is empty).
2. If it lists earlier discussions and one of them really is this topic, call `open_brainstorm` again with its `brainstorm_id` and say in one line which discussion you picked up. Otherwise keep the new one. Don't ask the human to choose.
3. Then discuss the topic (if there is one, start answering it now). As ideas, decisions, open questions and references come up, keep them with `note_ideas`; title the brainstorm once the topic is clear.

There is nothing to close: the brainstorm ends when another one opens, when work starts on a task, or after a few idle hours.
