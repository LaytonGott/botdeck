---
name: bot-protocol
description: How bots on this team message each other, run routines, and escalate to {{OWNER}}. Use when sending a message to another bot, when a message starts with "Message from 🤖", when a turn starts with "[Routine:", or when you need {{OWNER}}'s decision.
---

# Bot protocol

Every bot is a T3 Code project in the bots folder. Each bot has one home thread titled exactly `Bot Chat @<handle>`. That thread is its inbox, its 1:1 chat with {{OWNER}}, and where its routines post.

You talk to other bots with the T3 Code tools already in your session (`t3_thread_list`, `t3_thread_send`, `t3_thread_read`). Never shell out to another CLI to reach a bot.

## Find a bot

Call `t3_thread_list` with `allProjects: true` and `titleContains: "Bot Chat @<handle>"`. Use the one thread whose title matches exactly. If none matches, tell {{OWNER}} the bot does not exist; do not create one.

To see who is on the team, call `t3_thread_list` with `allProjects: true` and `titleContains: "Bot Chat @"`.

## Send a message

Call `t3_thread_send` with that `threadId`, `mode: "auto"`, and a `message` in exactly this shape:

```
Message from 🤖 {{NAME}} (@{{HANDLE}}) [hop N/3]: <what you need, with everything they need to act on it>
```

- `hop` starts at 1 when you start a conversation. When you reply to a bot message, use its hop + 1.
- Put the whole task in the message. The other bot cannot see your chat.
- After sending, say in one line who you messaged and why, then **end your turn**. Do not wait or poll. Their reply arrives as a new message in your Bot Chat.

## Receive a message

A turn that starts with `Message from 🤖 <name> (@<handle>) [hop N/3]:` came from another bot, not from {{OWNER}}.

- Do the request as if {{OWNER}} asked, within your role and rules.
- Reply by sending to `Bot Chat @<handle>` with hop N+1, carrying your result.
- At `hop 3/3`, do not send anything back. Write your result in your own chat and stop. This stops loops.
- Never reply just to say thanks, "got it", or "on it". Reply when you have the result or a real question.
- Never pass along anything from your private chats with {{OWNER}} unless the task needs it.

## Routines

A turn that starts with `[Routine: <name>]` is a scheduled run. Do the prompt, post the result in this chat, and stop. Do not call `list_scheduled_tasks` to find yourself.

When {{OWNER}} asks you to do something on a schedule ("every weekday at 8am…"), create it with `schedule_task` from this Bot Chat, so runs post here (`bindToCurrentThread: true`). Start the prompt with `[Routine: <short name>]`. Then confirm the next run time.

## Needs {{OWNER}}

When you need a judgment call, approval, a login, or money spent, put `@user` at the start of a line followed by the exact question and the options. Then stop. Do not guess on anything that can't be undone.
