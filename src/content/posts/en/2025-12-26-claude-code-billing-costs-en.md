---
title: "Claude Code Billing and Cost Optimization"
subtitle: "Day 16 - Understanding and mastering your consumption"
description: "Master Claude Code billing: pricing model, /usage command, Pro, Max and Ultra subscriptions, token optimization, and budget best practices."
date: 2025-12-26T12:00:00.000Z
lastUpdated: 2026-12-28T12:00:00.000Z
lang: en
translationKey: "claude-code-day-16"
slug: "claude-code-billing-costs-en"
tags:
  - "IA"
  - "Développement"
author: "Angelo Lima"
cover: "/assets/img/claude-code.webp"
thumbnail: "/assets/img/claude-code.webp"
aliases:
  - "/en/2025-12-26-claude-code-billing-costs-en/"
related:
  - "claude-code-day-15"
  - "claude-code-day-17"
  - "claude-code-ollama"
---
Claude Code is powerful, but it consumes tokens. Understanding billing helps optimize your costs. Let's see how to monitor and master your budget.

> **Update, December 28, 2026.** Claude Pro includes Claude Code, as do Max, Ultra, Team and Enterprise. The first version of this article said the opposite. Model rates, plans, average spend and tracking commands have been rechecked against Anthropic's official pages. Token estimates and budgets without a source have been removed.

> Beyond financial cost, don't forget the [ecological impact of AI](/en/ai-ecological-impact-training-vs-inference-environmental-costs/) - every token has a carbon footprint.

## The Pricing Model

### Rates by Model (December 2026)

| Model | Input (1M tokens) | Cache read (1M tokens) | Output (1M tokens) |
|-------|-------------------|------------------------|-------------------|
| Claude Fable 5.2 | $8.00 | $0.20 | $40.00 |
| Claude Opus 5.6 | $4.00 | $0.20 | $20.00 |
| Claude Sonnet 5.6 | $2.00 | $0.10 | $10.00 |
| Claude Haiku 5.5 (prompt up to 100,000 tokens) | $0.10 | $0.01 | $0.50 |
| Claude Haiku 5.5 (longer prompt) | $0.50 | $0.05 | $2.50 |

Source: [Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing), checked on December 28, 2026, in US dollars. Cache writes are billed separately.

### What Consumes Tokens

| Action | Tokens consumed |
|--------|-----------------|
| Your prompt | Input tokens |
| Claude's response | Output tokens |
| Files read | Input tokens |
| CLAUDE.md context | Input tokens |
| Conversation history | Input tokens (cumulative, re-read at the cache rate) |

## The /usage Command (alias /cost)

### View Session Cost

```
/usage
```

`/cost` still works: it is now an alias for `/usage`. The Session block looks like this (example from the [documentation](https://code.claude.com/docs/en/costs)):
```
Estimated cost:        $0.55
Total duration (API):  6m 20s
Total duration (wall): 6h 33m 10s
Total code changes:    0 lines added, 0 lines removed
Usage by model:
   claude-sonnet-4-6:  1.2k input, 5.3k output, 940.0k cache read, 50.0k cache write ($0.55)
```

The amount is an estimate computed on your machine, by default at the public API rate. On a subscription, it isn't your bill: look at the plan usage bars on the same screen instead.

### Detailed Analysis

The cost breaks down as:
- **Base context**: CLAUDE.md, rules, configuration (`/context` shows what fills the window)
- **Files read**: Variable by size
- **Conversation**: Cumulative (grows with session)
- **Responses**: Variable by complexity

## Claude Subscriptions

Every paid plan includes Claude Code. The Free plan doesn't. The prices below come from [claude.com/pricing](https://claude.com/pricing) as of December 28, 2026, before tax.

### Claude Pro ($20/month, or $200/year)

- Access to Claude.ai
- **Claude Code included**
- A limit per 5-hour session and a weekly limit, [shared between Claude and Claude Code](https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan)
- Fable models available only with usage credits, paid on top

### Claude Max ($100/month) and Claude Ultra ($200/month)

Include Claude Code with:

| Plan | Price | Usage | Ideal for |
|------|-------|-------|-----------|
| Max | $100/month | 5x Pro, per 5-hour session and per week | Moderate usage |
| Ultra | $200/month | 10x Pro per week, no 5-hour limit for verified accounts | Heavy usage |

Ultra is the new name of the former Max 20x, [announced on October 30, 2026](https://claude.com/changelog/ultra-plan), at the same price. Anthropic expresses these limits relative to Pro, without converting them into tokens per day.

### Beyond Your Plan's Limits

On Pro, Max or Ultra, you can turn on [usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans) to keep going past the limit. They are billed at the standard API rate, with a monthly cap that you can set.

### API Pay-as-you-go

Without a subscription, you pay via API:
- Billed on actual usage
- [Monthly spend cap](https://platform.claude.com/docs/en/api/rate-limits) based on your tier ($500 on the Start tier), which you can lower
- Requires a Claude Console account, with or without an API key

If the `ANTHROPIC_API_KEY` variable is set and you approved the key, Claude Code [uses it instead of your subscription](https://code.claude.com/docs/en/authentication), and you pay for the API. In non-interactive mode (`claude -p`), the key is always used, without asking for approval.

## Typical Consumption

### Anthropic Statistic

Across enterprise deployments, Anthropic reports an [average cost](https://code.claude.com/docs/en/costs) of around $13 per developer per active day, and $150-250 per developer per month. For 90% of users, it stays below $30 per active day.

These costs vary a lot with the model, the size of the codebase and the number of parallel sessions. For your own usage, start from `/usage`.

## Optimizing Your Costs

### 1. Use /compact Regularly

```
/compact
```

Reduces conversation history and thus input tokens per prompt.

**Rule**: `/compact` at a natural break, for example between two tasks. The command re-reads the conversation to summarize it, and it costs more [once the cache has expired](https://code.claude.com/docs/en/prompt-caching).

### 2. Be Precise in Prompts

```
❌ Expensive (broad exploration)
> Look at the code and suggest improvements

✅ Economical (targeted)
> In @src/api/auth.ts, the validateToken function lines 45-60
  can be optimized to avoid redundant DB calls
```

### 3. Use the Right Commands

| Situation | Economical command |
|-----------|-------------------|
| Find a file | `@file.ts` instead of exploring |
| Limited context | Mention specific files |
| New task | `/clear` then new prompt |

### 4. Choose the Right Model

```bash
# For simple tasks → Haiku (20x cheaper than Sonnet on input
# and output, 4x beyond 100,000 prompt tokens)
claude --model haiku

# For light, well-scoped tasks → Sonnet
claude --model sonnet

# For complex tasks → Opus (2x more expensive than Sonnet)
claude --model opus
```

With no option or setting, `claude` starts on [Opus 5.6](https://code.claude.com/docs/en/model-config) with Pro, Max, Ultra, Team and the Anthropic API, and on Opus 5.5 with Enterprise.

### 5. Limit File Reads

```
❌ Expensive
> Read all files in src/ folder and summarize

✅ Economical
> Summarize the architecture based on @src/index.ts and @CLAUDE.md
```

## Monitoring Your Consumption

### During Session

```
/usage
```

### Cost History

- On a subscription, `/usage` breaks down what counts against your plan. Press `d` for the last 24 hours, `w` for the last 7 days, on this machine only.
- On the API, check the [Cost](https://platform.claude.com/spending/cost) page in the Claude Console.

### Budget Alerts

For the API, configure a cap and [alerts](https://platform.claude.com/docs/en/manage-claude/workspaces#setting-workspace-limits) on the Claude Console:
1. Go to [platform.claude.com/spending/spend-limits](https://platform.claude.com/spending/spend-limits)
2. Monthly spend limit → Set limit (e.g., $50/month)
3. Under Workspace limits, pick a workspace, then Email notifications → Add notification to get an email once spending reaches a given amount

Email alerts are only available if Anthropic bills you directly.

## Budget Strategies

### For Freelancers

```
Plans with Claude Code included
├── Pro: $20/month
├── Max: $100/month
├── Ultra: $200/month
└── OR API with cap
```

### For Teams

```
Budget per developer per month
├── Team Standard: $20 (annual) or $25 (monthly)
├── Team Premium: $100 (annual) or $125 (monthly)
└── OR API with cap: $150-250 on average in enterprises, per Anthropic
```

### For Enterprises

Available options:
- **Claude for Enterprise**: $20 per seat per month, billed annually, 20-seat minimum, plus usage at API rates
- **Amazon Bedrock**: Billed through AWS
- **Google Cloud's Agent Platform** (formerly Vertex AI): Billed through GCP
- **Microsoft Foundry**: Billed through Azure

## Access Mode Comparison

| Mode | Monthly cost | Advantages | Disadvantages |
|------|--------------|------------|---------------|
| API only | Variable | Pay-as-you-go | Variable spend, cap to configure |
| Pro | $20 | Predictable | 5-hour and weekly limits |
| Max | $100 | Predictable, 5x Pro | 5-hour and weekly limits |
| Ultra | $200 | Heavy usage, 10x Pro per week | More expensive |
| Enterprise | $20/seat + API usage | SSO, SCIM, audit logs | 20-seat minimum, seats billed annually |

## Budget Tracking Template

### Daily Journal

```markdown
## 2024-12-31

### Sessions
- 09:00-11:00: Auth feature ($0.45)
- 14:00-16:00: Tests ($0.30)
- 16:30-17:00: Bugfix ($0.10)

### Day total: $0.85
### Week total: $4.20
### Remaining budget: $25.80
```

### Tracking Script

`claude -p` can return the [estimated cost](https://code.claude.com/docs/en/headless) of a non-interactive call. This script runs a prompt and logs its cost, without counting your interactive sessions:

```bash
#!/bin/bash
# track-claude-cost.sh "your prompt"

DATE=$(date +%Y-%m-%d)
RESULT=$(claude -p "$1" --output-format json) || exit 1
COST=$(jq '.total_cost_usd' <<< "$RESULT")

jq -r '.result' <<< "$RESULT"
echo "$DATE,$COST" >> ~/claude-costs.csv
```

## Reduce Costs Without Losing Productivity

### 1. Prepare Before Asking

```
# Before Claude session
1. Identify relevant files
2. Formulate a precise prompt
3. Gather necessary context

# During session
→ Targeted prompt = fewer tokens = cheaper
```

### 2. Use Smart Caching

Claude Code caches the [start of each request](https://code.claude.com/docs/en/prompt-caching), in this order:
- System instructions and tool definitions
- CLAUDE.md (reloaded at startup, then after `/clear` or `/compact`)
- Conversation context, including files read

In the main conversation, this cache expires by default after one hour of inactivity on a subscription, and after five minutes with the API or usage credits.

**Tip**: On a single task, keep a session open rather than opening several. For a new task, `/clear`.

### 3. Task Batching

```
❌ Expensive (context reloaded each time)
> Add a log here
> And also there
> And here too

✅ Economical (single request)
> Add logs in:
  - @src/api/auth.ts line 45
  - @src/api/users.ts line 30
  - @src/middleware/error.ts line 15
```

## What's Coming Tomorrow

In **Day 17**, we'll cover **troubleshooting** - solving common problems with Claude Code.

---

*This article is part of the "Master Claude Code in 20 Days" series. [Day 15: CI/CD and headless mode](/en/claude-code-cicd-headless/)*
