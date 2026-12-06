/**
 * Tour definitions for every product in the dashboard. A step outlines the
 * element matching `target` (a CSS selector, usually `[data-tour="…"]`) and
 * shows a card under it; without a target, or when the element is not on the
 * page (collapsed mobile sidebar, empty state), the card is centred.
 */

export type TourStep = { target?: string; title: string; body: string }
export type Tour = { key: string; label: string; steps: TourStep[] }

const nav = (k: string) => `[data-tour="nav-${k}"]`

export const OVERVIEW_TOUR: Tour = {
  key: "dashboard",
  label: "Dashboard",
  steps: [
    { title: "Welcome to Aivory", body: "A quick look at everything in your dashboard. Each product also has its own short tour: open the menu and choose Tour on any page." },
    { target: nav("console"), title: "Console", body: "Talk to your agents. Ask for work in plain language and approve what they want to do." },
    { target: nav("workspace"), title: "Workspace", body: "Rooms, requests, tasks and teams: where work with your people and agents is tracked." },
    { target: nav("crm"), title: "CRM", body: "Companies, contacts and deals, kept up to date by your agents." },
    { target: nav("agents"), title: "Agents", body: "Your team of AI agents. Pick one, customise it and see what it is working on." },
    { target: nav("diagnostics"), title: "Diagnostics", body: "Analyse how your business runs today and find where AI helps most." },
    { target: nav("blueprint"), title: "Blueprint", body: "The plan that comes out of a diagnostic: which processes to automate and how." },
    { target: nav("roadmap"), title: "Roadmap", body: "Your blueprint laid out in phases, so you know what to do first." },
    { target: nav("workflows"), title: "Workflows", body: "Automations you build on a canvas, with an AI copilot to help." },
    { target: nav("executionLogs"), title: "Execution logs", body: "Every run of your workflows and agents, with what happened and why." },
    { target: nav("integrations"), title: "Integrations", body: "Connect the tools you already use so agents and workflows can reach them." },
    { target: nav("templates"), title: "Automation templates", body: "Ready-made workflows you can add and adjust in a few clicks." },
    { target: nav("profile"), title: "Overview", body: "Your account at a glance: usage, plan and recent activity." },
    { target: "[data-tour=\"tour-button\"]", title: "Tour any time", body: "Choose Tour in the menu on any page to replay that product's tour." },
  ],
}

const tab = (k: string) => `[data-tour="${k}"]`

export const PRODUCT_TOURS: Record<string, Tour> = {
  "/console": {
    key: "console",
    label: "Console",
    steps: [
      { target: nav("console"), title: "Console", body: "Your main place to work with Aivory. Describe what you need and the right agent picks it up." },
      { target: tab("console-composer"), title: "Chat with your agents", body: "Type a request at the bottom. Type @ to call a specific agent. Answers, files and proposed actions appear in the conversation." },
      { target: nav("console"), title: "Approvals", body: "The number next to Console is how many agent actions wait for your OK. Nothing risky happens without it." },
    ],
  },
  "/workspace": {
    key: "workspace",
    label: "Workspace",
    steps: [
      { target: tab("my-tasks"), title: "My tasks", body: "Everything assigned to you across rooms. The red badge counts what is overdue or due today." },
      { target: tab("rooms-tab"), title: "Rooms", body: "Each approved project gets a room. The orange badge means an agent is waiting for your approval." },
      { target: tab("requests"), title: "Requests", body: "Start new work here. Owners also review their team's requests; the number shows how many are waiting." },
      { target: tab("timeline"), title: "Timeline", body: "Every room's tasks, deadlines and agent jobs on one calendar." },
      { target: tab("teams"), title: "Teams", body: "Invite people and set who can request projects (editors) and who approves them (owners)." },
    ],
  },
  "/crm": {
    key: "crm",
    label: "CRM",
    steps: [
      { target: tab("crm-tabs"), title: "Deals, companies, contacts", body: "Every person belongs to a company, so one page shows everyone you talk to there. Deals move through stages from Lead to Won; each stage shows its total." },
      { target: tab("crm-tabs"), title: "Activity", body: "Calls, emails, notes and tasks, from you and your agents, in the order they happened. Archived keeps what you no longer work on." },
      { target: tab("crm-agent"), title: "Let Lex fill it", body: "Give Lex access and it adds companies and contacts as it qualifies leads. Every change lands in the activity feed so you can check it." },
      { target: tab("crm-import"), title: "Bring your own data", body: "Import a CSV or an export from Google Contacts, HubSpot or Pipedrive, or load sample data to try the CRM first." },
    ],
  },
  "/agents": {
    key: "agents",
    label: "Agents",
    steps: [
      { target: '[data-tour="agents-grid"] > *:first-child', title: "Your agents", body: "Each agent has a role, such as sales, support or operations. Open one to see what it can do." },
      { target: tab("agent-configure"), title: "Make them yours", body: "Customise an agent's name, instructions and tools so it works the way your business does." },
      { target: tab("agents-credits"), title: "Usage", body: "The credit meter shows how much your agents have used this period." },
    ],
  },
  "/diagnostics": {
    key: "diagnostics",
    label: "Diagnostics",
    steps: [
      { target: tab("diag-header"), title: "Business diagnostic", body: "Answer questions about how your business runs, or upload documents, and Aether analyses where AI can help." },
      { target: tab("diag-hero"), title: "Free and Deep", body: "The free diagnostic gives a quick read. The deep one goes through your documents and processes for a fuller analysis." },
      { target: nav("blueprint"), title: "Next: Blueprint", body: "When a diagnostic finishes, its findings turn into a blueprint you can act on." },
    ],
  },
  "/blueprint": {
    key: "blueprint",
    label: "Blueprint",
    steps: [
      { target: tab("bp-header"), title: "Your blueprint", body: "The plan built from your diagnostic: your score, the processes worth automating and the expected effect." },
      { target: '[data-tour="bp-insights"] > *:nth-child(2)', title: "Review before you build", body: "Read each recommendation and decide what goes ahead." },
      { target: nav("roadmap"), title: "Next: Roadmap", body: "The roadmap puts the blueprint in order, phase by phase." },
    ],
  },
  "/roadmap": {
    key: "roadmap",
    label: "Roadmap",
    steps: [
      { target: tab("rm-timeline"), title: "Your roadmap", body: "The blueprint laid out in phases, so you know what to start with and what comes after." },
      { target: tab("rm-phase"), title: "Turn steps into work", body: "Use each phase as a to-do list for your team and agents, and build the matching workflows." },
      { target: nav("workflows"), title: "Next: Workflows", body: "Build the automations your roadmap calls for." },
    ],
  },
  "/workflows": {
    key: "workflows",
    label: "Workflows",
    steps: [
      { target: tab("wf-canvas"), title: "Workflow canvas", body: "Build an automation by adding steps (nodes) and connecting them. Each node does one thing, like reading an email or updating a sheet." },
      { target: "[aria-label=\"Open Aivory Aether\"]", title: "Ask the copilot", body: "Describe what you want in plain words and the AI copilot builds or edits the workflow for you." },
      { target: tab("wf-activate"), title: "Activate", body: "When it looks right, activate the workflow. Its runs show up in Execution logs." },
    ],
  },
  "/logs": {
    key: "logs",
    label: "Execution logs",
    steps: [
      { target: '[data-tour="logs-table"], [data-tour="logs-empty"]', title: "What ran, and how it went", body: "Each row is one run of a workflow or agent, with its time and result." },
      { target: "main [data-status]", title: "When something fails", body: "Open a failed run to see the step that stopped and the reason, then fix it in Workflows." },
    ],
  },
  "/integrations": {
    key: "integrations",
    label: "Integrations",
    steps: [
      { target: tab("int-app"), title: "Connect your tools", body: "Link email, calendars, chat, spreadsheets and more, so agents and workflows can work inside them." },
      { target: tab("int-connections"), title: "You stay in control", body: "Connect or disconnect a tool at any time. Agents only use what you have connected." },
    ],
  },
  "/templates": {
    key: "templates",
    label: "Automation templates",
    steps: [
      { target: tab("tpl-search"), title: "Start from a template", body: "Browse ready-made automations by category or search for what you need." },
      { target: tab("tpl-card"), title: "Add and adjust", body: "Open a template to see what it does, then add it to Workflows and change it to fit." },
    ],
  },
  "/overview": {
    key: "overview",
    label: "Overview",
    steps: [
      { target: tab("ov-usage"), title: "Your account at a glance", body: "Usage, plan and recent activity across all products." },
      { target: tab("ov-activity"), title: "Recent activity", body: "See the latest runs and changes without opening each product." },
    ],
  },
}

export function tourForPath(pathname: string): Tour {
  const hit = Object.keys(PRODUCT_TOURS).find((p) => pathname === p || pathname.startsWith(p + "/"))
  return hit ? PRODUCT_TOURS[hit] : OVERVIEW_TOUR
}

const doneKey = (key: string) => `aivory.tour.done.${key}`

export function isTourDone(key: string): boolean {
  try {
    return localStorage.getItem(doneKey(key)) === "1"
  } catch {
    return true // no storage: don't nag on every visit
  }
}

export function markTourDone(key: string) {
  try {
    localStorage.setItem(doneKey(key), "1")
  } catch {
    /* private mode: the tour just shows again next time */
  }
}

export const START_TOUR_EVENT = "aivory:start-tour"
