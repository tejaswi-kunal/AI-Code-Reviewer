# AI Folder Reviewer

AI-powered security-focused code review extension for Visual Studio Code using Google's Gemini models.

## 🚀 Overview

AI Folder Reviewer scans an entire project (or any selected subfolder) and performs automated security and reliability reviews directly inside VS Code.

Unlike traditional AI code assistants that focus heavily on refactoring and style suggestions, this extension prioritizes:

- Security vulnerabilities
- Runtime bugs
- Reliability issues
- Dangerous coding patterns

Every proposed change is reviewed through VS Code's native Diff Editor, allowing developers to approve or reject fixes before they are applied.

---

## ✨ Features

### 🔍 Full Project Analysis

Recursively scans project files including:

- JavaScript (.js)
- TypeScript (.ts)
- React (.jsx, .tsx)
- HTML (.html)
- CSS (.css)

Automatically ignores:

- node_modules
- .git
- dist
- build

---

### 🔴 Security Review

The AI actively searches for:

#### Injection Vulnerabilities

- SQL Injection
- NoSQL Injection
- Command Injection

#### Cross-Site Scripting (XSS)

- innerHTML
- dangerouslySetInnerHTML
- Unsafe DOM manipulation

#### Path Traversal

- User-controlled file paths
- Unsafe filesystem access

#### Hardcoded Secrets

- API Keys
- JWT Secrets
- Passwords
- Database Connection Strings

#### Weak Cryptography

- Insecure token generation
- Math.random() misuse
- Deprecated hashing algorithms

#### Prototype Pollution

- Unsafe object merging

#### Dangerous Code Execution

- eval()
- new Function()
- setTimeout("string")

---

### 🟠 Reliability & Bug Detection

The extension also detects:

- Null/undefined reference errors
- Missing returns in callbacks
- Unhandled Promise rejections
- Missing error handling
- Common runtime failures

---

### ⚖️ Human-in-the-Loop Workflow

Before any modification is applied:

1. AI generates a fix.
2. A temporary version of the file is created.
3. VS Code opens a native side-by-side diff.
4. You choose:

   - ✅ Accept
   - ❌ Reject

Nothing is changed without your approval.

---

### 📊 Review Summary

After completion, a detailed report is generated:

```text
📊 AI SECURITY & CODE REVIEW COMPLETE

Execution Summary:
- Files Analyzed: 42
- Fixes Proposed: 8
- Fixes Accepted by User: 6
- Fixes Rejected by User: 2

🔴 CRITICAL SECURITY FIXES:
- [ACCEPTED] api/users.js: Patched NoSQL injection vulnerability.

🟠 BUG FIXES:
- [ACCEPTED] app.js: Added null check for user object.
```

Token usage statistics are also displayed.

---

## 📦 Installation

### From Source

Clone the repository:

```bash
git clone https://github.com/yourusername/ai-folder-reviewer.git
cd ai-folder-reviewer
```

Install dependencies:

```bash
npm install
```

Launch Extension Development Host:

```text
F5
```

---

## 🔑 Gemini API Key Setup

On first run, the extension will ask for a Gemini API Key.

The key is securely stored in VS Code settings:

```json
{
  "aiFolderReviewer.geminiApiKey": "YOUR_API_KEY"
}
```

Get an API key from:

https://aistudio.google.com/

---

## ▶️ Usage

### Review Entire Workspace

1. Open a project in VS Code.
2. Open Command Palette:

```text
Ctrl + Shift + P
```

3. Run:

```text
AI Folder Reviewer: Review Folder
```

---

### Review Specific Subfolder

1. Right-click any folder in Explorer.
2. Select:

```text
AI Folder Reviewer: Review Folder
```

The extension will analyze only the selected folder.

---

## 🛠 Architecture

```text
VS Code Extension
        │
        ▼
 Gemini AI Agent
        │
        ├── list_files()
        ├── read_file()
        └── write_file()
                │
                ▼
         VS Code Diff View
                │
        Accept / Reject
                │
                ▼
         Apply Changes
```

---

## 📂 Project Structure

```text
.
├── extension.js
├── package.json
├── README.md
└── node_modules/
```

---

## 🔒 Safety Mechanisms

### Infinite Loop Protection

The extension tracks reviewed files using:

```js
const processedFiles = new Set();
```

Rejected files cannot be modified again during the same session.

---

### Temporary File Isolation

AI-generated changes are written to temporary files first:

```text
/tmp/ai-fix-*
```

This prevents accidental overwrites.

---

### Automatic Cleanup

Temporary files are removed when the extension is deactivated.

---

## 📈 Current Limitations

- Supports only JS/TS/React/HTML/CSS.
- Single Gemini API key configuration.
- Large repositories may consume significant tokens.
- Security findings depend on model accuracy and should be reviewed manually.

---

## 🧠 Powered By

- Visual Studio Code Extension API
- Google Gemini
- Node.js
- fs/promises

---

## 🤝 Contributing

Contributions are welcome.

Feel free to submit:

- Bug reports
- Feature requests
- Security improvements
- Pull requests

---

## 📄 License

This project is licensed under the MIT License. See the LICENSE file for details.


## ⚠️ Disclaimer

This extension assists developers in identifying potential vulnerabilities and bugs, but it is not a replacement for professional security audits, code reviews, penetration testing, or static analysis tools.

Always review AI-generated changes before deploying to production.

---

## 🚨 Known Issue

In some cases, Gemini may return a **503 Service Unavailable** error during analysis.

This error originates from the Gemini API service itself (temporary overload, rate limiting, or service availability issues) and is **not caused by this extension's code**.

If you encounter a 503 error:

- Wait a few moments and try again.
- Verify your Gemini API key is valid.
- Check Gemini service status.
- Retry the review operation.

Most 503 errors are temporary and resolve automatically.