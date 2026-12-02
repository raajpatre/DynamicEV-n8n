export const N8N_URL = import.meta.env.VITE_N8N_URL || "http://localhost:5678";
export const CHAT_WEBHOOK_ID = import.meta.env.VITE_CHAT_WEBHOOK_ID || "315ec3de-f4d2-4ced-a004-7567b5df2a2e";
export const AGENT_WORKFLOW_ID = import.meta.env.VITE_AGENT_WORKFLOW_ID || "kmrm8Dcj5vdwbktV";
export const runUrl = (workflowId, executionId) =>
  `${N8N_URL}/workflow/${workflowId || AGENT_WORKFLOW_ID}/executions/${executionId}`;
export const agentUrl = () => `${N8N_URL}/workflow/${AGENT_WORKFLOW_ID}`;
