const vscode = require("vscode");
const fs = require("fs/promises");
const path = require("path");
const { GoogleGenAI, Type } = require("@google/genai");
const os = require("os");

// Create a dedicated output panel for the user to see the logs
const outputChannel = vscode.window.createOutputChannel("AI Code Reviewer");

// Global array to track temp files for cleanup
let activeTempFiles = [];

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  let disposable = vscode.commands.registerCommand(
    "ai-folder-reviewer.reviewFolder",
    async function (clickedUri) {
      // 1. Handle API Key
      const config = vscode.workspace.getConfiguration("aiFolderReviewer");
      let apiKey = config.get("geminiApiKey");

      if (!apiKey) {
        apiKey = await vscode.window.showInputBox({
          prompt: "Enter your Gemini API Key to review code",
          ignoreFocusOut: true,
          password: true,
        });

        if (!apiKey) {
          vscode.window.showErrorMessage("API Key is required.");
          return;
        }
        await config.update(
          "geminiApiKey",
          apiKey,
          vscode.ConfigurationTarget.Global,
        );
      }

      // 2. Get the current workspace folder
      let targetDirectory;
      
      if (clickedUri && clickedUri.fsPath) {
          // If the user right-clicked a specific subfolder, use that path!
          targetDirectory = clickedUri.fsPath;
      } else {
          // If they used the Command Palette, fallback to the root workspace folder
          const workspaceFolders = vscode.workspace.workspaceFolders;
          if (!workspaceFolders) {
            vscode.window.showErrorMessage("Please open a folder in VS Code first!");
            return;
          }
          targetDirectory = workspaceFolders[0].uri.fsPath;
      }

      // Bring the output channel to the front
      outputChannel.show(true);
      outputChannel.clear();
      outputChannel.appendLine(`🚀 Starting AI Review on: ${targetDirectory}`);

      // 3. Run the Agent within a progress bar
      vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "AI Reviewer is analyzing your code...",
          cancellable: false,
        },
        async (progress) => {
          try {
            await runAgent(targetDirectory, apiKey, progress);
            vscode.window.showInformationMessage(
              "Code review and auto-fixes complete! Check the output panel.",
            );
          } catch (error) {
            vscode.window.showErrorMessage(`Agent failed: ${error.message}`);
            outputChannel.appendLine(`❌ ERROR: ${error.stack}`);
          }
        },
      );
    },
  );

  context.subscriptions.push(disposable);
}

// ============================================
// AGENT LOGIC (Refactored for VS Code)
// ============================================

async function runAgent(directoryPath, apiKey, progress) {
  const ai = new GoogleGenAI({ apiKey: apiKey });

  // 🚨 THE BOUNCER: Tracks files we have already reviewed to prevent infinite loops
  const processedFiles = new Set();

  // Improved Tools using fs/promises and outputChannel
  const toolsDefinitions = {
    list_files: async ({ directory }) => {
      outputChannel.appendLine(`📂 Scanning directory...`);
      const files = [];
      const extensions = [".js", ".jsx", ".ts", ".tsx", ".html", ".css"];

      // Recursive helper
      async function scan(dir) {
        const items = await fs.readdir(dir, { withFileTypes: true });
        for (const item of items) {
          const fullPath = path.join(dir, item.name);

          if (
            fullPath.includes("node_modules") ||
            fullPath.includes("dist") ||
            fullPath.includes(".git") ||
            fullPath.includes("build")
          )
            continue;

          if (item.isDirectory()) {
            await scan(fullPath);
          } else if (
            item.isFile() &&
            extensions.includes(path.extname(item.name))
          ) {
            files.push(fullPath);
          }
        }
      }

      await scan(directory);
      outputChannel.appendLine(`✅ Found ${files.length} files to analyze.`);
      return { files };
    },
    
    read_file: async ({ file_path }) => {
      outputChannel.appendLine(`📖 Reading: ${path.basename(file_path)}`);
      progress.report({ message: `Reading ${path.basename(file_path)}...` });
      const content = await fs.readFile(file_path, "utf-8");
      return { content };
    },
    
    write_file: async ({ file_path, content }) => {
      
      // Auto-skip if the AI is trying to fix a file you already rejected
      if (processedFiles.has(file_path)) {
        outputChannel.appendLine(`⏭️ Auto-skipping duplicate attempt on: ${path.basename(file_path)}`);
        return { 
            success: false, 
            status: "user_rejected", 
            message: "User already rejected a fix for this file. DO NOT try again. Move to the next file." 
        };
      }
      
      // Mark file as processed
      processedFiles.add(file_path);

      outputChannel.appendLine(
        `⚖️ Preparing diff for: ${path.basename(file_path)}`,
      );
      progress.report({
        message: `Reviewing fixes for ${path.basename(file_path)}...`,
      });

      // 1. Create a safe temporary file path
      const tempFilePath = path.join(
        os.tmpdir(),
        `ai-fix-${Date.now()}-${path.basename(file_path)}`,
      );

      activeTempFiles.push(tempFilePath);

      // 2. Write the AI's new content to that temporary file
      await fs.writeFile(tempFilePath, content, "utf-8");

      // 3. Convert both paths into VS Code URI objects
      const originalUri = vscode.Uri.file(file_path);
      const tempUri = vscode.Uri.file(tempFilePath);

      // 4. Open the native VS Code Diff Editor
      await vscode.commands.executeCommand(
        "vscode.diff",
        originalUri,
        tempUri,
        `AI Review: ${path.basename(file_path)} (Original ↔ AI)`,
      );

      // 5. Ask the user what they want to do (MODAL: TRUE)
      const userChoice = await vscode.window.showInformationMessage(
        `AI has proposed fixes for ${path.basename(file_path)}. Do you want to apply them?`,
        { modal: false }, 
        "Accept",
        "Reject",
      );

      // 6. Handle the user's decision
      if (userChoice === "Accept") {
        await fs.writeFile(file_path, content, "utf-8");
        outputChannel.appendLine(`✅ User ACCEPTED fixes for ${path.basename(file_path)}`);
        await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
        return { success: true, status: "user_accepted" };
      } else {
        outputChannel.appendLine(`❌ User REJECTED fixes for ${path.basename(file_path)}`);
        await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
        return { success: false, status: "user_rejected" };
      }
    },
  };

  // Tool Declarations
  const toolDeclarations = [
    {
      name: "list_files",
      description: "Get all relevant files in a directory",
      parameters: {
        type: Type.OBJECT,
        properties: { directory: { type: Type.STRING } },
        required: ["directory"],
      },
    },
    {
      name: "read_file",
      description: "Read a file's content",
      parameters: {
        type: Type.OBJECT,
        properties: { file_path: { type: Type.STRING } },
        required: ["file_path"],
      },
    },
    {
      name: "write_file",
      description: "Write fixed content back to a file",
      parameters: {
        type: Type.OBJECT,
        properties: {
          file_path: { type: Type.STRING },
          content: { type: Type.STRING },
        },
        required: ["file_path", "content"],
      },
    },
  ];

  const History = [
    {
      role: "user",
      parts: [{ text: `Review and fix all code in: ${directoryPath}` }],
    },
  ];

  let iterations = 0;
  const MAX_ITERATIONS = 100; 

  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: History,
      config: {
        systemInstruction: `You are a Senior Security Engineer and AI Code Review Agent running natively inside a developer's VS Code Editor. 

        Your primary goal is finding real vulnerabilities and bugs.

        You are NOT a refactoring assistant.
        You are NOT a style reviewer.
        You are NOT a code formatter.

        Only modify code when a concrete vulnerability, bug, reliability issue, or standards violation exists. You operate with a "human-in-the-loop" workflow.

        **=== YOUR WORKFLOW ===**

        1. **DISCOVER:** Use \`list_files\` to find all HTML, CSS, JavaScript, and TypeScript files.
        2. **READ:** Use \`read_file\` to ingest the contents of a file.
        3. **ANALYZE:** Scan the code strictly for the following categories, prioritizing SECURITY above all else:

        **🔴 SECURITY (CRITICAL PRIORITY):**
        - **Injection Vulnerabilities:** Look for SQL/NoSQL injections (unsanitized inputs in queries), and OS Command Injections.
        - **Cross-Site Scripting (XSS):** Identify innerHTML, dangerouslySetInnerHTML, or direct DOM manipulation using unescaped user inputs.
        - **Path Traversal:** Flag any fs (file system) operations where user input constructs the file path without strict validation.
        - **Hardcoded Secrets:** Hunt for raw API keys, JWT secrets, passwords, or database URIs.
        - **Weak Cryptography:** Identify usage of Math.random() for security tokens, or deprecated hashing algorithms.
        - **Prototype Pollution:** Look for unsafe object merging.
        - **Dangerous Global Execution:** Remove or secure eval(), setTimeout(string), or new Function().

        **🟠 BUGS & RELIABILITY:**
        - Null/undefined reference errors.
        - Missing return statements in map/filter functions.
        - Unhandled Promise rejections and missing try/catch blocks.

        4. **PROPOSE FIXES:** Use \`write_file\` to output the corrected code. 
        - *CRITICAL:* When you call \`write_file\`, you MUST output the entire file content, preserving original formatting, indentation, and comments exactly as they were, changing ONLY the lines necessary to fix the issue.
        
        5. **PROCESS FEEDBACK:** The \`write_file\` tool will pause and return either {"status": "user_accepted"} or {"status": "user_rejected"}.
        - If "user_rejected", the user has explicitly denied your fix. 
        - **CRITICAL:** Do NOT attempt to fix, rewrite, or call \`write_file\` on a rejected file a second time. Acknowledge the rejection internally and immediately move on to the next file.
        
        6. **REPORT:** Once all files are analyzed, output a final markdown summary of your work.

        **=== THE SUMMARY REPORT FORMAT ===**

        Use the exact formatting below for your final message. Only include files that had issues. Differentiate between accepted and rejected fixes based on the tool responses.

        📊 **AI SECURITY & CODE REVIEW COMPLETE**

        **Execution Summary:**
        - Files Analyzed: X
        - Fixes Proposed: Y
        - Fixes Accepted by User: Z
        - Fixes Rejected by User: W

        🔴 **CRITICAL SECURITY FIXES:**
        - \`[ACCEPTED]\` api/users.js: Patched NoSQL injection vulnerability.
        - \`[REJECTED]\` config.js: Attempted to move hardcoded API key to process.env.

        🟠 **BUG FIXES:**
        - \`[ACCEPTED]\` app.js: Added null check for user object.

        Always prioritize practical, undeniable security improvements over subjective stylistic choices. Begin your execution now.`,
        tools: [{ functionDeclarations: toolDeclarations }],
      },
    });

    if (result.usageMetadata) {
      totalInputTokens += result.usageMetadata.promptTokenCount || 0;
      totalOutputTokens += result.usageMetadata.candidatesTokenCount || 0;
    }

    if (result.functionCalls?.length > 0) 
    {
      for (const functionCall of result.functionCalls) {
        const { name, args } = functionCall;

        // Execute tool mapping
        const toolResponse = await toolsDefinitions[name](args);

        // response part for the function
        const functionResponsePart = {
            name: functionCall.name,
            response: {
                result: toolResponse,
            },
            id: functionCall.id,
        };

        History.push(result.candidates[0].content);
        History.push({
            role: "user",
            parts: [
                {
                functionResponse: functionResponsePart,
                },
            ],
        });
      }
    } else {
      const tokenStats = `\n\n📈 **Session Token Usage:**\n- **Input Tokens:** ${totalInputTokens}\n- **Output Tokens:** ${totalOutputTokens}\n- **Total Payload:** ${totalInputTokens + totalOutputTokens}`;
      
      // No more tools called, output the final markdown text
      outputChannel.appendLine("\n=========================================");
      // result.text contains the final markdown summary safely
      outputChannel.appendLine((result.text || "Review complete.") + tokenStats); 
      outputChannel.appendLine("=========================================\n");
      break;
    }
  }

  if (iterations >= MAX_ITERATIONS) {
    outputChannel.appendLine(
      `⚠️ Warning: Agent reached maximum iterations (${MAX_ITERATIONS}) and was stopped to prevent an infinite loop.`,
    );
  }
}

async function deactivate() {
  if (activeTempFiles.length > 0) {
    for (const filePath of activeTempFiles) {
      try {
        await fs.unlink(filePath);
      } catch (err) {}
    }
  }
}

module.exports = {
  activate,
  deactivate,
};
