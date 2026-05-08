/**
 * data.js - Manages data structures and state for the Ambient Calculus Simulator
 * Implements the Ambient model as described in the research paper "A Scheme for Implementing Ambient Calculus over an ARC Framework"
 */

// Core data structures
let ambientTree = {};
let instructions = [];
let currentIndex = 0;
let history = [];
let undone = [];
let blockingOperations = [];

// Node color palette with vibrant colors
const nodeColors = [
  "#3b82f6", // Blue
  "#10b981", // Green
  "#8b5cf6", // Purple
  "#f59e0b", // Orange
  "#ef4444", // Red
  "#ec4899", // Pink
  "#6366f1", // Indigo
  "#14b8a6", // Teal
];

// Operation color map
const operationColors = {
  "create": "#10b981",
  "in": "#3b82f6",
  "out": "#f59e0b",
  "open": "#8b5cf6",
  "lock": "#ef4444",
  "release": "#ec4899",
  "addProcess": "#6366f1",
  "transported_home": "#22c55e", // Custom for agent recall/transport
  "disconnect": "#a855f7",
  "reconnect": "#22c55e",
  "recall": "#9240db" // A distinct color for recall
};

// SVG paths for icons
const lockIconPath = "M9,-3 L9,3 A2,2 0 0 1 7,5 L-7,5 A2,2 0 0 1 -9,3 L-9,-3 A2,2 0 0 1 -7,-5 L7,-5 A2,2 0 0 1 9,-3 Z M-3,-5 L-3,-9 A3,4 0 0 1 3,-9 A3,4 0 0 1 3,-5";
const blockedIconPath = "M0,-14 L12,7 L-12,7 Z";

/**
 * Class representing an Ambient [cite: 1, 10]
 * Follows the composite pattern described in the research paper [cite: 1, 42]
 */
class Ambient {
  /**
   * Create a new ambient [cite: 1, 20]
   * @param {string} name - Name of the ambient [cite: 1, 20]
   * @param {Ambient|null} parent - Parent ambient
   * @param {string} type - Optional: Type of ambient (e.g., "Ambient", "Host")
   */
  constructor(name, parent = null, type = "Ambient") {
    this.name = name;
    this.parent = parent;
    this.children = [];
    this.processes = []; // Stores actual Process objects [cite: 1, 43]
   this.color = nodeColors[0]; // Always use blue color for all nodes
    this.isLocked = false;
    this.isBlocked = false; // Indicates if this ambient is blocked from performing an operation or is a target of a blocked operation
    this.operation = "create"; // Last operation that affected this ambient
    this.createdAt = Date.now();
    this.lastModified = Date.now(); // Timestamp of last modification/operation for animation
    this.operationAnimation = "operation-create"; // CSS class for animation
    this.type = type; // e.g., "Ambient", "Host", "Autonomous", "Messenger", "Controlled", "Greedy", "Monitored", "Disconnected Machine"
    // isRemote is no longer applicable in a pure JS local simulation of hosts
    // this.isRemote = false;

    // If the ambient is created with a parent, add it to the parent's children [cite: 1, 48, 69]
    if (parent) {
      parent.addChild(this);
    }
  }

  /**
   * Add a child ambient [cite: 1, 74]
   * @param {Ambient} child - The child ambient to add
   */
  addChild(child) {
    this.children.push(child);
    child.parent = this;
  }

  /**
   * Remove a child ambient
   * @param {Ambient} child - The child ambient to remove
   */
  removeChild(child) {
    this.children = this.children.filter(c => c !== child);
  }

  /**
   * Add a process to this ambient [cite: 1, 56]
   * @param {Process} processInstance - The Process instance to add
   */
  addProcess(processInstance) {
    this.processes.push(processInstance);
    processInstance.ambient = this; // Ensure process knows its ambient
    // In a simulated thread environment, processes would be managed by a scheduler
    if (processInstance.execute) {
        processInstance.execute(); // Immediately "run" the process
    }
  }

  /**
   * Remove a process from this ambient
   * @param {Process} processInstance - The Process instance to remove
   */
  removeProcess(processInstance) {
      this.processes = this.processes.filter(p => p !== processInstance);
  }

  /**
   * Execute an 'in' operation to move this ambient into a sibling [cite: 1, 28-29, 71]
   * @param {string} targetName - Name of the target ambient
   * @returns {boolean} Whether the operation was successful
   */
  in(targetName) {
    // Check if ambient is locked 
    if (this.isLocked) {
        console.log(`Ambient ${this.name} is locked, 'in' operation blocked.`);
        this.isBlocked = true;
        this.operation = "in"; // Mark what operation was attempted and blocked
        this.lastModified = Date.now();
        return false;
    }

    // Find the target ambient (could be multiple with same name) [cite: 1, 30]
    const targets = findAllAmbients(targetName);
    for (const target of targets) {
      // Target must be a sibling and not self [cite: 1, 29, 204]
      // And target ambient must not be locked 
      if (this.parent === target.parent && this.name !== target.name && !target.isLocked) {
        // Capability check is handled by hasCapability before calling this.
        // If hasCapability passed, then proceed.

        // Perform the move
        this.parent.removeChild(this); // Remove from current parent
        target.addChild(this); // Add to target as child
        this.parent = target; // Update parent reference
        this.operation = "in";
        this.lastMoved = Date.now();
        this.lastModified = Date.now();
        this.operationAnimation = "operation-in";
        this.isBlocked = false; // Unblock if it was blocked
        return true;
      }
    }
    this.isBlocked = true; // Block if no valid target found or capability missing
    this.operation = "in"; // Mark what operation was attempted and blocked
    this.lastModified = Date.now();
    return false;
  }

  /**
   * Execute an 'out' operation to move this ambient out of its parent [cite: 1, 23, 72]
   * @param {string} parentName - Name of the parent ambient (to match for capability, as per [cite: 1, 23, 209])
   * @returns {boolean} Whether the operation was successful
   */
  out(parentName) {
    // Check if ambient is locked 
    if (this.isLocked) {
        console.log(`Ambient ${this.name} is locked, 'out' operation blocked.`);
        this.isBlocked = true;
        this.operation = "out"; // Mark what operation was attempted and blocked
        this.lastModified = Date.now();
        return false;
    }

    // Must have a parent and a grandparent to move out to become a sibling of its old parent [cite: 1, 208-209]
    if (this.parent && this.parent.parent) {
      // Current parent's name must match 'parentName' for 'out' [cite: 1, 23, 209]
      // And the parent ambient must not be locked (implicitly, as it's part of the context allowing the 'out')
      if (this.parent.name === parentName && !this.parent.isLocked) {
        // Capability check is handled by hasCapability before calling this.
        const oldParent = this.parent;
        const grandParent = this.parent.parent;

        oldParent.removeChild(this); // Remove from current parent
        grandParent.addChild(this); // Add to grandparent, becoming sibling of oldParent
        this.parent = grandParent; // Update parent reference
        this.operation = "out";
        this.lastMoved = Date.now();
        this.lastModified = Date.now();
        this.operationAnimation = "operation-out";
        this.isBlocked = false; // Unblock if it was blocked
        return true;
      }
    }
    this.isBlocked = true; // Block if no valid parent/grandparent or capability missing
    this.operation = "out"; // Mark what operation was attempted and blocked
    this.lastModified = Date.now();
    return false;
  }

  /**
   * Execute an 'open' operation to dissolve a child ambient [cite: 1, 31, 73]
   * @param {string} childName - Name of the child ambient to open
   * @returns {boolean} Whether the operation was successful
   */
  open(childName) {
    // Check if ambient (the opener) is locked 
    if (this.isLocked) {
        console.log(`Ambient ${this.name} is locked, 'open' operation blocked.`);
        this.isBlocked = true;
        this.operation = "open"; // Mark what operation was attempted and blocked
        this.lastModified = Date.now();
        return false;
    }

    // Find the child ambient to open [cite: 1, 82]
    const childToOpen = this.children.find(c => c.name === childName);
    // The child to open must also not be locked (implicitly, as open dissolves its boundary)
    if (!childToOpen || childToOpen.isLocked) {
      this.isBlocked = true;
      this.operation = "open"; // Mark what operation was attempted and blocked
      this.lastModified = Date.now();
      return false;
    }

    // Capability check is handled by hasCapability before calling this.
    // 'this' ambient is the parent of 'childToOpen'.
    // The paper [cite: 1, 31] says "The process that executes open has to be a sibling of n for open to be successful."
    // This is a common point of interpretation. In an OOP model, the parent typically "opens" its child.
    // We assume the capability check reflects this.

    // Move all the child's children up to this ambient [cite: 1, 82]
    // Create a copy to iterate while modifying the original children array
    [...childToOpen.children].forEach(grandchild => {
      childToOpen.removeChild(grandchild); // Remove from childToOpen
      this.addChild(grandchild); // Add to current ambient
      grandchild.operation = "open"; // Mark operation on moved ambient
      grandchild.lastMoved = Date.now();
      grandchild.lastModified = Date.now();
      grandchild.operationAnimation = "operation-open";
    });

    // Move all the child's processes up to this ambient [cite: 1, 82]
    // Create a copy to iterate while modifying the original processes array
    [...childToOpen.processes].forEach(proc => {
        childToOpen.removeProcess(proc); // Remove from childToOpen
        this.addProcess(proc); // Add to current ambient
        proc.ambient = this; // Update process's ambient reference
    });

    // Remove the child ambient itself [cite: 1, 82]
    this.removeChild(childToOpen);
    this.operation = "open"; // Operation on 'this' ambient (which opened the child)
    this.lastModified = Date.now();
    this.isBlocked = false; // Unblock if it was blocked
    return true;
  }

  /**
   * Lock this ambient (prevents movement operations: in, out, open)
   */
  lock() {
    this.isLocked = true;
    this.operation = "lock";
    this.lastModified = Date.now();
    // Block any processes within this ambient that might rely on ambient mobility
    this.processes.forEach(p => p.block("ambient locked"));
  }

  /**
   * Release the lock on this ambient
   */
  release() {
    this.isLocked = false;
    this.operation = "release";
    this.lastModified = Date.now();
    // Unblock any processes within this ambient
    this.processes.forEach(p => p.unblock("ambient unlocked"));
  }

  /**
   * Convert this ambient to a string representation for Ambient Calculus notation [cite: 1, 20]
   * @returns {string} String representation of this ambient
   */
  toString() {
    let result = `${this.name}[`;

    // Add processes
    if (this.processes && this.processes.length > 0) {
      // Processes are just names in the notation, but objects internally
      result += this.processes.map(p => p.name).join(" | ");
    }

    // Add children
    if (this.children && this.children.length > 0) {
      if (this.processes && this.processes.length > 0) {
        result += " | ";
      }
      result += this.children.map(child => child.toString()).join(" | ");
    }

    result += "]";
    return result;
  }
}

/**
 * Class representing a Process [cite: 1, 52]
 * A Process is a control agent that can execute within an ambient [cite: 1, 21]
 */
class Process {
  /**
   * Create a new process
   * @param {string} name - Name of the process
   * @param {Ambient} ambient - The ambient this process runs in
   */
  constructor(name, ambient) {
    this.name = name;
    this.ambient = ambient; // Reference to the Ambient instance
    this.state = 'ready';  // ready, running, blocked, completed
    this.id = Math.random().toString(36).substring(2, 9); // Unique ID for tracking
    this.creationTime = Date.now();
    this.type = "Process"; // Default type, can be overridden by AgentProcess subclasses
  }

  /**
   * Execute this process (simulated) [cite: 1, 58]
   * This method can be overridden by subclasses for specific behaviors.
   * @param {Object} context - Execution context (optional, for passing data)
   */
  execute(context) {
    if (this.state === 'blocked' || this.state === 'completed') {
        console.log(`Process ${this.name} (ID: ${this.id}) cannot execute in current state: ${this.state}`);
        return;
    }
    this.state = 'running';
    console.log(`Process ${this.name} (ID: ${this.id}) started in ambient ${this.ambient.name}`);

    // Simulate process execution over time
    // Basic processes might complete, agents might have continuous behavior
    setTimeout(() => {
      if (this.state === 'running') { // Only mark completed if not blocked in between
        this.state = 'completed';
        console.log(`Process ${this.name} (ID: ${this.id}) completed in ambient ${this.ambient.name}`);
      }
    }, Math.random() * 2000 + 500); // Random duration between 0.5 and 2.5 seconds
  }

  /**
   * Simulate a blocking operation for a process
   * @param {string} reason - Reason for blocking
   */
  block(reason = "unknown") {
      if (this.state !== 'completed') {
          this.state = 'blocked';
          console.log(`Process ${this.name} (ID: ${this.id}) is blocked: ${reason}`);
      }
  }

  /**
   * Simulate unblocking a process
   */
  unblock() {
      if (this.state === 'blocked') {
          this.state = 'ready'; // Or 'running' if it was mid-execution
          console.log(`Process ${this.name} (ID: ${this.id}) is unblocked.`);
          // If a process was blocked during its 'execute' timeout, it might resume here
          // For now, it just changes state, and a re-execution would be needed if it's an agent
      }
  }
}

/**
 * Base class for Agent Abstractions, extending Process.
 * Agents are specialized processes that exhibit specific mobility patterns [cite: 125, 143]
 */
class AgentProcess extends Process {
    constructor(name, ambient) {
        super(name, ambient);
        this.agentType = this.constructor.name; // E.g., "AutonomousAgent"
    }

    async performAgentAction() {
        // Placeholder for agent-specific logic, to be overridden by subclasses
        console.log(`${this.agentType} ${this.name} performing generic agent action.`);
    }

    // Override the base execute to include common agent loop or delegation
    async execute() {
        this.state = 'running';
        console.log(`${this.agentType} Agent ${this.name} started its execution loop.`);
        await this.performAgentAction();
        // Agents might not always complete, but rather wait or move again
        // this.state = 'completed'; // Agents often have continuous behavior
    }
}


/**
 * Reset the ambient tree to its initial state
 */
function resetTree() {
  ambientTree = new Ambient("root", null, "Host"); // Root is a Host ambient
  history = [];
  undone = [];
  currentIndex = 0;
  blockingOperations = [];
  // Clear any existing processes from previous runs - this is implicitly handled by new tree
  if (flowAnimationFrame) {
    cancelAnimationFrame(flowAnimationFrame);
    flowAnimationFrame = null;
  }
  flowParticles = [];
}

/**
 * Reset the entire simulation
 */
function resetSimulation() {
  resetTree();
  visualize();
  showEnhancedNotification("Reset", "Simulation has been reset", "info");
}

/**
 * Find an ambient with the given name in the tree
 * @param {string} name - Name of the ambient to find
 * @param {Object} node - Current node in the search (defaults to root)
 * @returns {Object|null} The found ambient or null
 */
function findAmbient(name, node = ambientTree) {
  if (node.name === name) return node;
  for (const child of node.children || []) {
    const found = findAmbient(name, child);
    if (found) return found;
  }
  return null;
}

/**
 * Find all ambients with the given name in the tree
 * @param {string} name - Name of the ambients to find
 * @param {Object} node - Current node in the search (defaults to root)
 * @param {Array} results - Array to store results (internal use)
 * @returns {Array} Array of matching ambients
 */
function findAllAmbients(name, node = ambientTree, results = []) {
  if (node.name === name) {
    results.push(node);
  }
  for (const child of node.children || []) {
    findAllAmbients(name, child, results);
  }
  return results;
}

/**
 * Check if an ambient has the capability to perform an operation
 * Capabilities control access [cite: 125, 199]
 * @param {string} callerName - Name of the ambient trying to perform the operation
 * @param {string} targetName - Name of the ambient that is the target of the operation
 * @param {string} operation - The operation type ('in', 'out', or 'open')
 * @returns {boolean} Whether the caller has the capability
 */
function hasCapability(callerName, targetName, operation) {
  const caller = findAmbient(callerName);
  const target = findAmbient(targetName);

  if (!caller) return false;

  if (operation === "in") {
    // For 'in' operation, target must be a sibling ambient [cite: 1, 29, 204]
    // Both caller and target must not be locked 
    return caller.parent && target && target.parent && caller.parent === target.parent && caller.name !== target.name && !caller.isLocked && !target.isLocked;
  } else if (operation === "out") {
    // For 'out' operation, caller's parent must match targetName (the parent it's trying to exit) [cite: 1, 23, 209]
    // The calling ambient must not be locked 
    // Also, must have a grandparent to move out to [cite: 1, 208-209]
    return caller.parent && caller.parent.name === targetName && caller.parent.parent && !caller.isLocked;
  } else if (operation === "open") {
    // For 'open' operation, the ambient performing 'open' (caller) must have 'targetName' as a direct child [cite: 1, 31]
    // The calling ambient (parent) must not be locked 
    // The child to be opened must also not be locked (as its boundary is dissolved)
    return caller.children.some(child => child.name === targetName) && !caller.isLocked && !target.isLocked;
  }

  return false;
}

/**
 * Helper function to detect small screens
 */
function isMobileOrSmallScreen() {
  return window.innerWidth < 1024 || window.innerHeight < 768;
}

/**
 * Utility function to debounce function calls
 * @param {Function} func - The function to debounce
 * @param {number} wait - The debounce delay in milliseconds
 * @returns {Function} Debounced function
 */
function debounce(func, wait) {
  let timeout;
  return function() {
    const context = this;
    const args = arguments;
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      func.apply(context, args);
    }, wait);
  };
}

/**
 * Convert the ambient tree to Ambient Calculus notation [cite: 1, 20]
 * @returns {string} String representation of the ambient tree
 */
function getAmbientCalculusNotation() {
  return ambientTree.toString();
}

/**
 * Export a sample JSON file for demonstration
 */
function exportSampleJSON() {
  const sampleJSON = {
    instructions: [
      { operation: "create", target: "HostA", value: "root", type: "Host" },
      { operation: "create", target: "HostB", value: "root", type: "Host" },
      { operation: "create", target: "HostC", value: "root", type: "Host" },
      { operation: "create", target: "MyAmbient", value: "HostA" },
      { operation: "addProcess", target: "MyAmbient", value: "P1" },
      { operation: "addProcess", target: "MyAmbient", value: "P2" },
      { operation: "create", target: "ChildAmbient", value: "MyAmbient" },
      { operation: "create", type: "Autonomous", target: "AutoAgent", value: "HostA", itinerary: ["HostB", "HostC", "HostA"] },
      { operation: "create", type: "Messenger", target: "MsgAgent", value: "HostA" },
      { operation: "create", type: "Controlled", target: "CtrlAgent", value: "HostB" },
      { operation: "create", type: "Greedy", target: "GrdAgent", value: "HostC" },
      { operation: "create", type: "Monitored", target: "MonAgent", value: "HostA", originator: "root" },
      { operation: "create", type: "Disconnected", target: "MachineX", value: "root" },
      { operation: "in", target: "MyAmbient", value: "HostB" }, // MyAmbient in HostA attempts to move into HostB (sibling of HostA)
      { operation: "out", target: "MyAmbient", value: "HostB" }, // MyAmbient in HostB attempts to move out of HostB (its parent)
      { operation: "open", target: "MyAmbient", value: "ChildAmbient" }, // MyAmbient opens ChildAmbient
      { operation: "lock", target: "MyAmbient" },
      { operation: "release", target: "MyAmbient" },
      { operation: "disconnect", target: "MachineX" },
      { operation: "reconnect", target: "MachineX" },
      { operation: "recall", target: "CtrlAgent", value: "root" } // This would typically be an action by 'root' or another agent
    ]
  };

  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(sampleJSON, null, 2));
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", "sample_ambient.json");
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();

  showEnhancedNotification("Download", "Sample JSON file has been downloaded", "success");
}