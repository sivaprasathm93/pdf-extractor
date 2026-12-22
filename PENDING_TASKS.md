# Pending Tasks

## 🤖 AI Agent for Auto-Fixing Bank Rules
**Priority:** High  
**Status:** Pending (waiting for Gemini API key)

### Description
Implement an LLM-based agent that automatically analyzes and updates bank parsing rules when extracted data is incorrect.

### How to get Gemini API Key (Free Tier)
1. Go to [Google AI Studio](https://aistudio.google.com/apikey)
2. Sign in with Google account
3. Click "Create API Key"
4. Select or create a Google Cloud project
5. Copy the generated API key

### Free tier limits
- Gemini 2.0 Flash: 15 req/min, 1M tokens/day
- No credit card required

### Implementation Plan
1. **Backend: `/api/fix` endpoint**
   - Receives raw cell data + current (wrong) extraction result
   - Sends narration lines + expected transaction count to Gemini
   - Gemini returns correctly grouped narrations
   - Returns corrected transactions to frontend

2. **Frontend: "Fix with AI" button**
   - Appears when extraction results are shown
   - Shows a settings dialog for API key (stored in localStorage)
   - Sends raw data to backend for AI correction
   - Updates the table with corrected results

3. **Rule Learning (future)**
   - Save AI corrections as learned rules per bank
   - Auto-apply learned rules before calling AI next time
   - Reduce API calls over time

---

## 📋 Other Pending Items

### Multi-page support for more banks
- Test the browser reader with real HDFC, Kotak and HDFC card statements; so far it
  has only seen made-up lookalikes
- Test with SBI, ICICI, Axis statements
- Each may have different table structures

### Batch PDF processing
- Allow importing multiple PDFs at once (`toXlsx()` in `src/export/xlsx.ts` already
  takes several statements and adds a sheet for each)
- Merge transactions across statements

### Date range filtering
- Add date filter controls above the data table
- Filter extracted transactions by date range

### Per-bank parsing rules (only if generic matching proves insufficient)
- `backend/bank_rules.py` held per-bank classes that nothing imported; it was
  removed rather than left to drift out of sync with the real parser
- The generic header-keyword matching in `map_columns()` covers every statement
  tested so far, so reintroduce per-bank rules only when a real statement needs
  something keywords can't express — and wire them in from the start

### Known limitations worth fixing
- **Counters are inflatable.** `POST /api/track` has no auth or rate limit
- **Counters are not durable.** SQLite in a local file; Render's free tier wipes
  it on every deploy. Needs a hosted DB to survive
- **Previews are instance-local.** Uploads live in the machine's temp directory,
  so scaling the backend past one instance would break `/api/preview/<id>`
