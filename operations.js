/**
 * operations.js - Implements ambient calculus operations and code generator
 * Updated to support agent abstractions and process execution
 */

/**
 * Handle a file upload by parsing the JSON and loading the instructions
 * @param {Event} event - The file input change event
 */
// operations.js
function handleFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const json = JSON.parse(e.target.result);

      resetTree();                         // fresh tree
      history = []; undone = []; currentIndex = 0;

      const initial = json.initial_ambients || [];
      const program = json.program || json.instructions || [];

      // Phase 1: expand initial ambients into create steps
      const boot = [];
      for (const a of initial) {
        boot.push({
          operation: "create",
          target: a.name,
          value: a.parent || "root",
          type: a.type || "Ambient",
          itinerary: a.itinerary || [],
          originator: a.originator || null
        });
      }
      // Insert a sentinel so "Next" can stop building and switch to agent/program mode
      boot.push({ operation: "create_done" });

      // Store the two-phase stream
      instructions = [...boot, ...program];
      visualize(); updateHistory(); updateThreadVisualization();
      showEnhancedNotification("File Loaded", "Model + program ready.", "success");
    } catch (err) {
      showEnhancedNotification("Error", "Invalid JSON file.", "error");
    }
  };
  reader.readAsText(file);
}


/**
 * Check and attempt to execute currently blocked operations
 * @returns {number} Number of operations that were unblocked and executed
 */
function checkAndProcessBlockedOperations() {
    const newBlockingOperations = [];
    let processed = 0;
    let anyUnblocked = false;

    // Iterate in reverse to allow removal during iteration if needed, or just build new list
    for (let i = 0; i < blockingOperations.length; i++) {
      const op = blockingOperations[i];
      const ambient = findAmbient(op.target);

      // If ambient no longer exists (e.g., opened by another operation), skip
      if (!ambient) {
        console.log(`Blocked operation for ${op.target} skipped: ambient no longer exists.`);
        continue;
      }

      let success = false;
      let wasBlockedBefore = ambient.isBlocked;

      // Reset blocked status for re-evaluation
      ambient.isBlocked = false;
      getAllProcesses(ambient).forEach(p => p.unblock(`re-evaluating blocked operation`));

      // Attempt to re-execute the instruction based on the operation type
      switch (op.operation) {
        case "in":
          // Re-check capabilities and lock status before attempting
          if (hasCapability(op.target, op.value, "in") && !ambient.isLocked) {
              success = ambient.in(op.value);
          }
          break;
        case "out":
          if (hasCapability(op.target, op.value, "out") && !ambient.isLocked) {
              success = ambient.out(op.value);
          }
          break;
        case "open":
          if (hasCapability(op.target, op.value, "open") && !ambient.isLocked) {
              success = ambient.open(op.value);
          }
          break;
        case "disconnect": // For DisconnectedMachineAmbient
            if (ambient.type === "Disconnected Machine" && !ambient.isDisconnected) { // Only disconnect if not already
                ambient.disconnect();
                success = true;
            }
            break;
        case "reconnect": // For DisconnectedMachineAmbient
            if (ambient.type === "Disconnected Machine" && ambient.isDisconnected) { // Only reconnect if disconnected
                ambient.reconnect();
                success = true;
            }
            break;
        case "recall": // Specific to ControlledAgent
            const originatorHome = findAmbient(op.value || "root");
            if (ambient.type === "Controlled" && originatorHome) {
                const controlAgentName = `ControlAgentFor_${op.target}`;
                let controlAgent = findAmbient(controlAgentName);
                if (!controlAgent) {
                    controlAgent = new ControlAgentAmbient(controlAgentName, originatorHome, op.target, originatorHome.name);
                    originatorHome.addChild(controlAgent);
                    showEnhancedNotification("Control Agent Created", `Control Agent "${controlAgentName}" launched for recall.`, "info");
                }
                if (controlAgent.processes.find(p => p.name.startsWith('navigator_'))?.state !== 'running') {
                    controlAgent.processes.find(p => p.name.startsWith('navigator_'))?.execute();
                }
                success = true; // Mark recall attempt as processed
            }
            break;
        default:
            console.warn(`Blocked operation '${op.operation}' is not set up for automatic re-processing.`);
            break;
      }

      if (success) {
        processed++;
        anyUnblocked = true;
        showEnhancedNotification("Operation Unblocked",
          `"${op.operation}" operation for "${op.target}" succeeded`,
          "success");
        // Update history entry to reflect it's no longer blocked
        const historyEntry = history.find(item =>
            item.operation === op.operation &&
            item.target === op.target &&
            item.value === op.value &&
            item.blocked === true
        );
        if (historyEntry) {
            historyEntry.blocked = false;
            historyEntry.success = true;
        }
        // Ensure ambient's blocked state is truly false after success
        if (ambient) ambient.isBlocked = false;
        getAllProcesses(ambient).forEach(p => p.unblock(`operation ${op.operation} succeeded`));

      } else {
        // If not successful, re-add to blocked list and restore blocked status on ambient
        newBlockingOperations.push(op);
        if (ambient && wasBlockedBefore) { // Only re-block if it was blocked before and failed to unblock
            ambient.isBlocked = true;
            ambient.lastModified = Date.now();
            getAllProcesses(ambient).forEach(p => p.block(`still waiting for ${op.operation}`));
        }
      }
    }

    blockingOperations = newBlockingOperations; // Update the list of blocked operations

    if (anyUnblocked) {
      visualize();
      updateHistory(); // History needs to be updated with unblocked ops
      updateThreadVisualization();
      // Recursively check if unblocking one operation unblocked others
      setTimeout(() => checkAndProcessBlockedOperations(), 200);
    } else if (blockingOperations.length > 0) {
      showEnhancedNotification("Blocked Operations",
        `${blockingOperations.length} operation${blockingOperations.length > 1 ? 's' : ''} still blocked`,
        "info");
    } else {
      showEnhancedNotification("No Blocked Operations", "All operations are clear to execute", "success");
    }

    return processed;
}


/**
 * Execute the next step in the instruction list
 */
function nextStep() {
    if (currentIndex >= instructions.length) {
      // If no more instructions, try to process any blocked operations
      if (blockingOperations.length > 0) {
        const processed = checkAndProcessBlockedOperations();
        if (processed > 0) {
          // If any operations were unblocked, they might have enabled others
          return;
        }
      }
      showEnhancedNotification("Complete", "All instructions executed", "success");
      return;
    }

    const instruction = instructions[currentIndex++];
    let success = false;
    let blocked = false;
    let operationEffectedAmbient = findAmbient(instruction.target); // Default affected ambient

    // For 'create' operation, targetAmbient doesn't exist yet, parent does.
    if (instruction.operation === "create") {
        success = applyCreateOperation(instruction.target, instruction.value, instruction.type, instruction.itinerary, instruction.originator);
        operationEffectedAmbient = findAmbient(instruction.target); // Get the newly created ambient
        if (!success) {
            // Creation failed, but wasn't blocked in the sense of waiting for capability
            history.push({
                ...instruction,
                index: currentIndex - 1,
                success: false,
                blocked: false
            });
            updateHistory();
            visualize();
            return;
        }
    } else {
        // For non-create operations, target ambient must exist.
        if (!operationEffectedAmbient) {
          showEnhancedNotification("Error", `Ambient "${instruction.target}" not found for operation "${instruction.operation}"`, "error");
          history.push({
            ...instruction,
            index: currentIndex - 1,
            success: false,
            blocked: false // Not blocked, just target missing
          });
          updateHistory();
          visualize();
          return;
        }

        switch (instruction.operation) {
            case "in":
                if (!hasCapability(instruction.target, instruction.value, "in") || operationEffectedAmbient.isLocked) {
                    blocked = true;
                } else {
                    success = operationEffectedAmbient.in(instruction.value);
                }
                break;
            case "out":
                if (!hasCapability(instruction.target, instruction.value, "out") || operationEffectedAmbient.isLocked) {
                    blocked = true;
                } else {
                    success = operationEffectedAmbient.out(instruction.value);
                }
                break;
            case "open":
                if (!hasCapability(instruction.target, instruction.value, "open") || operationEffectedAmbient.isLocked) {
                    blocked = true;
                } else {
                    success = operationEffectedAmbient.open(instruction.value);
                }
                break;
            case "lock":
                operationEffectedAmbient.lock();
                success = true;
                break;
            case "release":
                operationEffectedAmbient.release();
                success = true;
                break;
            case "addProcess":
                const newProcess = new Process(instruction.value, operationEffectedAmbient);
                operationEffectedAmbient.addProcess(newProcess);
                success = true;
                break;
            case "disconnect": // For DisconnectedMachineAmbient
                if (operationEffectedAmbient instanceof DisconnectedMachineAmbient) {
                    operationEffectedAmbient.disconnect();
                    success = true;
                } else {
                    showEnhancedNotification("Error", `Ambient "${instruction.target}" is not a Disconnected Machine.`, "error");
                }
                break;
            case "reconnect": // For DisconnectedMachineAmbient
                if (operationEffectedAmbient instanceof DisconnectedMachineAmbient) {
                    operationEffectedAmbient.reconnect();
                    success = true;
                } else {
                    showEnhancedNotification("Error", `Ambient "${instruction.target}" is not a Disconnected Machine.`, "error");
                }
                break;
            case "recall": // Specific to ControlledAgent, initiated by an Originator/ControlAgent
                // Assumes 'value' is the originator's home (e.g., "root")
                const originatorHome = findAmbient(instruction.value || "root");
                if (operationEffectedAmbient.type === "Controlled" && originatorHome) {
                    const controlAgentName = `ControlAgentFor_${instruction.target}`;
                    let controlAgent = findAmbient(controlAgentName);
                    if (!controlAgent) {
                        controlAgent = new ControlAgentAmbient(controlAgentName, originatorHome, instruction.target, originatorHome.name);
                        originatorHome.addChild(controlAgent);
                        showEnhancedNotification("Control Agent Created", `Control Agent "${controlAgentName}" launched.`, "info");
                    }
                    // Trigger the control agent's logic to find and recall the target
                    controlAgent.processes.find(p => p.name.startsWith('navigator_')).execute();
                    success = true;
                } else {
                    showEnhancedNotification("Error", `Recall operation invalid for ${instruction.target} or missing originator.`, "error");
                }
                break;
            default:
                showEnhancedNotification("Error", `Unknown operation: ${instruction.operation}`, "error");
                break;
        }
    }

    if (instruction.operation === "create_done") {
  showEnhancedNotification("Setup Complete", "Initial tree constructed.", "success");
  history.push({ ...instruction, index: currentIndex - 1, blocked: false, success: true });
  visualize(); updateHistory(); updateThreadVisualization();
  return;
}

if (instruction.operation === "agent_step") {
  const ag = findAmbient(instruction.agent);
  if (!ag) {
    showEnhancedNotification("Error", `Agent "${instruction.agent}" not found.`, "error");
    history.push({ ...instruction, index: currentIndex - 1, blocked: false, success: false });
    return;
  }
  // Dispatch by type
  switch (ag.type) {
    case "Autonomous":
      success = stepAutonomous(ag);      // implement below
      break;
    case "Messenger":
      success = stepMessenger(ag);       // user-driven from current host
      break;
    case "Controlled":
      success = stepControlled(ag);      // root-driven
      break;
    case "Greedy":
      success = stepGreedy(ag);          // min-load child/neighbor
      break;
    case "Phoenix":
      success = stepPhoenix(ag);         // clone/delete leftmost child; later activation
      break;
    case "Disconnected Machine":
    case "Disconnected":
      success = stepDisconnected(ag);    // toggle offline/online
      break;
    default:
      showEnhancedNotification("Info", `No agent behavior for type ${ag.type}.`, "info");
      success = true;
  }
  history.push({ ...instruction, index: currentIndex - 1, blocked: false, success });
  visualize(); updateHistory(); updateThreadVisualization();
  return;
}


    // Handle blocking and history push after evaluating success/blocked
    if (blocked || !success && instruction.operation !== "create") { // 'create' cannot be "blocked" in the same way
        blockingOperations.push({ ...instruction });
        if (operationEffectedAmbient) {
            operationEffectedAmbient.isBlocked = true;
            operationEffectedAmbient.lastModified = Date.now();
            operationEffectedAmbient.operation = instruction.operation; // Store attempted operation
            getAllProcesses(operationEffectedAmbient).forEach(p => p.block(`waiting for ${instruction.operation}`));
        }
        history.push({
            ...instruction,
            index: currentIndex - 1,
            blocked: true,
            success: false
        });
        showEnhancedNotification("Operation Blocked",
            `"${instruction.operation}" operation for "${instruction.target}" is waiting for capability or lock.`,
            "error");
        showCode(operationEffectedAmbient ? operationEffectedAmbient.name : "root", instruction.operation + "_blocked");

    } else { // Operation was successful or a creation
        history.push({
            ...instruction,
            index: currentIndex - 1,
            blocked: false,
            success: true
        });
        showEnhancedNotification("Step Executed",
            `Operation "${instruction.operation}" on "${instruction.target}"${instruction.value ? ` with "${instruction.value}"` : ""}`,
            "success");
        if (operationEffectedAmbient) {
            operationEffectedAmbient.isBlocked = false; // Ensure it's not marked as blocked after success
            showCode(operationEffectedAmbient.name, instruction.operation);
        }
    }

    undone = []; // Clear undone history on new operation

    visualize();
    updateHistory();
    updateThreadVisualization();

    // Check if any blocked operations can now be executed (e.g., if a lock was released or agent moved)
    if (blockingOperations.length > 0) {
      setTimeout(() => {
        checkAndProcessBlockedOperations();
      }, 500); // Small delay to allow visual update
    }
}

/**
 * Apply a create operation to create a new ambient or agent
 * @param {string} name - Name of the ambient/agent to create
 * @param {string} parentName - Name of the parent ambient
 * @param {string} type - Optional: Type of agent to create (e.g., "Autonomous", "Messenger")
 * @param {Array} itinerary - Optional: Itinerary for AutonomousAgent
 * @param {string} originator - Optional: Originator for Monitored/Controlled Agents
 * @returns {boolean} Whether the creation was successful
 */


function stepAutonomous(agent) {
  const plan = agent.itinerary || [];
  agent.currentItineraryIndex = agent.currentItineraryIndex || 0;
  if (agent.currentItineraryIndex >= plan.length - 1) return true;

  const here = plan[agent.currentItineraryIndex];
  const next = plan[agent.currentItineraryIndex + 1];

  // Move: if next is a sibling => 'in next'; else if we are inside next => no-op; else try 'out here' then 'in next'
  let ok = true;
  if (agent.parent?.name !== next) {
    const sibling = findAmbient(next);
    if (sibling && sibling.parent === agent.parent) {
      ok = agent.in(next);
    } else if (agent.parent?.name === here && agent.parent?.parent) {
      ok = agent.out(here);  // bubble up
      if (ok) ok = agent.in(next);
    }
  }
  if (ok) agent.currentItineraryIndex++;
  return ok;
}


function applyCreateOperation(name, parentName = "root", type = "Ambient", itinerary = [], originator = null) {
    const parentAmbient = findAmbient(parentName);
    if (!parentAmbient) {
      showEnhancedNotification("Error", `Parent ambient "${parentName}" not found for creating ${name}`, "error");
      return false;
    }

    // Basic check for name uniqueness among siblings or direct children
    if (parentAmbient.children.some(child => child.name === name)) {
        showEnhancedNotification("Error", `Ambient "${name}" already exists under "${parentName}". Please choose a unique name.`, "error");
        return false;
    }

    let newAmbient;
    switch (type) {
        case "Autonomous":
            newAmbient = new AutonomousAgent(name, parentAmbient, itinerary); // Pass itinerary
            break;
        case "Messenger":
            newAmbient = new MessengerAgentAmbient(name, parentAmbient);
            break;
        case "Controlled":
            newAmbient = new ControlledAgentAmbient(name, parentAmbient);
            break;
        case "Greedy":
            newAmbient = new GreedyAgent(name, parentAmbient);
            break;
        case "Monitored":
            // Originator is typically the parent ambient's name or a specific host name
            newAmbient = new MonitoredAgentAmbient(name, parentAmbient, originator || "root"); // Default originator to "root"
            break;
        case "Disconnected":
            newAmbient = new DisconnectedMachineAmbient(name, parentAmbient);
            break;
        case "ControlAgent": // Create helper ControlAgent (usually not direct user instruction)
            newAmbient = new ControlAgentAmbient(name, parentAmbient, itinerary[0], originator); // itinerary[0] would be targetAgentName
            break;
        case "Ambient":
        case "Host": // Allow explicit host type
        default:
            newAmbient = new Ambient(name, parentAmbient, type); // Pass type for display/logic
            break;
    }

    if (newAmbient) {
        newAmbient.operation = "create"; // Mark as created
        newAmbient.lastModified = Date.now(); // Set creation time for animation
        return true;
    }
    return false;
}

/**
 * Apply an operation to an ambient (called by nextStep or drag-and-drop)
 * @param {string} operation - The operation type
 * @param {string} target - The target ambient name (the ambient performing the operation or being affected)
 * @param {string} value - The value for the operation (e.g., target for in/out/open, process name for addProcess)
 * @returns {boolean} Whether the operation was successful
 */
function applyOperation(operation, target, value) {
    const ambient = findAmbient(target);
    if (!ambient) {
      return false;
    }

    // Pre-check for locks
    if (ambient.isLocked && (operation === "in" || operation === "out" || operation === "open")) {
        console.log(`${operation} operation on ${target} blocked due to lock.`);
        ambient.isBlocked = true;
        ambient.lastModified = Date.now();
        ambient.operation = operation;
        getAllProcesses(ambient).forEach(p => p.block(`ambient locked, cannot perform ${operation}`));
        return false;
    }

    switch (operation) {
      case "in":
        return ambient.in(value);
      case "out":
        return ambient.out(value);
      case "open":
        return ambient.open(value);
      case "lock":
        ambient.lock();
        return true;
      case "release":
        ambient.release();
        return true;
      case "addProcess":
        // Value is process name, create an instance of Process
        const newProcess = new Process(value, ambient);
        ambient.addProcess(newProcess);
        return true;
      case "disconnect": // For DisconnectedMachineAmbient
          if (ambient instanceof DisconnectedMachineAmbient) {
              ambient.disconnect();
              return true;
          }
          return false;
      case "reconnect": // For DisconnectedMachineAmbient
          if (ambient instanceof DisconnectedMachineAmbient) {
              ambient.reconnect();
              return true;
          }
          return false;
      case "recall": // This operation is specific to the ControlAgent
          // The 'recall' instruction would typically be on a ControlAgent instance.
          // For now, if we apply it directly to the ControlledAgent, it will simply be marked.
          if (ambient.type === "Controlled") {
              // This should ideally trigger the ControlAgent's logic, not the ControlledAgent's directly.
              // We'll let the instruction handler in nextStep orchestrate the ControlAgent.
              console.warn(`Direct 'recall' on ControlledAgent ${target} initiated. This should be via ControlAgent.`);
              return true; // Mark as processed
          }
          return false;
      default:
        return false;
    }
}

/**
 * Generate and display the code for a specific operation.
 * This function now generates C# code that aligns with the research paper implementation. 
 * @param {string} targetName - The name of the ambient being affected by/performing the operation
 * @param {string} operation - The operation type (e.g., "in", "out", "open", "create", "lock", "release", "addProcess", "in_blocked")
 */
function showCode(targetName, operation) {
    const codeBox = document.getElementById("nodeDetailCodeBox") || document.getElementById("codeBox");
    if (!codeBox) return;

    // Get the actual ambient instance to check its type
    const targetAmbient = findAmbient(targetName);
    const ambientClassName = targetAmbient ? targetAmbient.constructor.name : "Ambient"; // E.g., "AutonomousAgent", "DisconnectedMachineAmbient"

    let codeContent = "";

    switch (operation) {
      case "create":
        codeContent = `
public class CreateAmbientOperation : AbstractAmbient {
    private string ambientName;
    private string parentName;
    private string ambientType; // Added for agent abstractions

    public CreateAmbientOperation(string name, string parent, string type, Ambient callerAmbient) : base(callerAmbient) {
        this.ambientName = name;
        this.parentName = parent;
        this.ambientType = type;
    }

    public override void Execute() {
        // Find the parent ambient by name
        Ambient parent = FindAmbient(parentName);
        if (parent != null) {
            // Create a new Ambient instance and add it to the parent's children
            Ambient newAmbient;
            switch (ambientType) {
                case "Autonomous":
                    newAmbient = new AutonomousAgent(new Name(ambientName), parent, /* itinerary */);
                    break;
                case "Messenger":
                    newAmbient = new MessengerAgentAmbient(new Name(ambientName), parent);
                    break;
                case "Controlled":
                    newAmbient = new ControlledAgentAmbient(new Name(ambientName), parent);
                    break;
                case "Greedy":
                    newAmbient = new GreedyAgent(new Name(ambientName), parent);
                    break;
                case "Monitored":
                    newAmbient = new MonitoredAgentAmbient(new Name(ambientName), parent, /* originator */);
                    break;
                case "Disconnected":
                    newAmbient = new DisconnectedMachineAmbient(new Name(ambientName), parent);
                    break;
                default:
                    newAmbient = new Ambient(new Name(ambientName), parent);
                    break;
            }
            Console.WriteLine("Created ambient: " + ambientName + " (" + ambientType + ") under " + parentName);
        } else {
            Console.WriteLine("Error: Parent ambient " + parentName + " not found.");
        }
    }
}`;
        break;
      case "in":
        codeContent = `
public class InOperation : AbstractAmbient {
    private string callerAmbientName;
    private string targetAmbientName;

    public InOperation(string caller, string target, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.targetAmbientName = target;
    }

    public override bool CanExecute() {
        // Check if the caller ambient is a sibling of the target ambient [cite: 1, 29, 204]
        // and if both are not locked. 
        Ambient caller = FindAmbient(callerAmbientName);
        Ambient target = FindAmbient(targetAmbientName);
        if (caller == null || target == null) return false;
        if (caller.IsLocked || target.IsLocked) return false; // Both must be unlocked
        return caller.Parent != null && target.Parent != null && caller.Parent.Name == target.Parent.Name && caller.Name != target.Name;
    }

    public override void Execute() {
        // Example: 'in a.P' moves the calling ambient into ambient 'a' [cite: 1, 28-29]
        Ambient caller = FindAmbient(callerAmbientName);
        Ambient target = FindAmbient(targetAmbientName);

        if (caller != null && target != null && caller.Parent != null && caller.Parent.Name == target.Parent.Name && caller.Name != target.Name && !caller.IsLocked && !target.IsLocked) {
            // Remove caller from its current parent's children
            caller.Parent.RemoveChild(caller);
            // Add caller to target's children
            target.AddChild(caller);
            Console.WriteLine(callerAmbientName + " moved into " + targetAmbientName);
        } else {
            Console.WriteLine("In operation failed: " + callerAmbientName + " could not move into " + targetAmbientName + ". Check sibling status or lock.");
        }
    }
}`;
        break;
      case "in_blocked":
        codeContent = `
public class InOperationBlocked : AbstractAmbient {
    private string callerAmbientName;
    private string targetAmbientName;

    public InOperationBlocked(string caller, string target, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.targetAmbientName = target;
    }

    public override bool CanExecute() {
        // Operation blocked because target ambient is not a sibling or caller/target is locked.
        // Will block until the required named Ambient is available as sibling and unlocked. [cite: 1, 22, 205]
        return false; // Always returns false as it represents a blocked state
    }

    public override void Execute() {
        Console.WriteLine("Operation 'in' blocked for " + callerAmbientName + ": waiting for " + targetAmbientName + " to be available as sibling and unlocked.");
    }
}`;
        break;
      case "out":
        codeContent = `
public class OutOperation : AbstractAmbient {
    private string callerAmbientName;
    private string targetParentName; // Name of the parent ambient to move out of

    public OutOperation(string caller, string targetParent, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.targetParentName = targetParent;
    }

    public override bool CanExecute() {
        // Check if the current parent's name matches targetParentName and if caller is not locked.
        Ambient caller = FindAmbient(callerAmbientName);
        if (caller == null || caller.Parent == null || caller.IsLocked) return false; // Caller must not be locked 
        // Must have a grandparent to move out to become its sibling [cite: 1, 208-209]
        return caller.Parent.Name == targetParentName && caller.Parent.Parent != null;
    }

    public override void Execute() {
        // Example: 'out m.P+' moves the calling ambient out of parent ambient m. [cite: 1, 23]
        Ambient caller = FindAmbient(callerAmbientName);

        if (caller != null && caller.Parent != null && caller.Parent.Name == targetParentName && caller.Parent.Parent != null && !caller.IsLocked) {
            Ambient oldParent = caller.Parent;
            Ambient grandParent = oldParent.Parent; // The parent of the ambient we are exiting

            // Remove caller from its current parent
            oldParent.RemoveChild(caller);
            // Add caller to the grandparent, becoming a sibling of its old parent
            grandParent.AddChild(caller);
            Console.WriteLine(callerAmbientName + " moved out of " + targetParentName);
        } else {
            Console.WriteLine("Out operation failed: " + callerAmbientName + " could not move out of " + targetParentName + ". Check parent, grandparent, or lock status.");
        }
    }
}`;
        break;
      case "out_blocked":
        codeContent = `
public class OutOperationBlocked : AbstractAmbient {
    private string callerAmbientName;
    private string targetParentName;

    public OutOperationBlocked(string caller, string targetParent, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.targetParentName = targetParent;
    }

    public override bool CanExecute() {
        // Operation blocked because caller's parent's name does not match targetParentName or caller/parent is locked.
        // Will block till the named ambient is available as parent and unlocked. [cite: 1, 23, 209]
        return false; // Always returns false as it represents a blocked state
    }

    public override void Execute() {
        Console.WriteLine("Operation 'out' blocked for " + callerAmbientName + ": waiting for parent " + targetParentName + " and unlocked state.");
    }
}`;
        break;
      case "open":
        codeContent = `
public class OpenOperation : AbstractAmbient {
    private string callerAmbientName; // The ambient performing the open (parent of childToOpen)
    private string childToOpenName; // The child ambient to be opened

    public OpenOperation(string caller, string child, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.childToOpenName = child;
    }

    public override bool CanExecute() {
        // Check if caller ambient has the child named childToOpenName and caller is not locked.
        // Also, the child itself must not be locked for its boundary to dissolve.
        Ambient caller = FindAmbient(callerAmbientName);
        Ambient childToOpen = FindAmbient(childToOpenName);
        if (caller == null || caller.IsLocked || childToOpen == null || childToOpen.IsLocked) return false; // Caller and child must be unlocked 
        return caller.Children.Any(c => c.Name == childToOpenName); // Child must be a direct child of caller [cite: 1, 31]
    }

    public override void Execute() {
        // Example: 'open n.P' opens ambient named n and continues with process P. [cite: 1, 31]
        Ambient caller = FindAmbient(callerAmbientName);
        Ambient childToOpen = caller?.Children.Find(c => c.Name == childToOpenName);

        if (caller != null && childToOpen != null && !caller.IsLocked && !childToOpen.IsLocked) {
            // Move all children of 'childToOpen' to 'caller' [cite: 1, 82]
            foreach (Ambient grandchild in new List<Ambient>(childToOpen.Children.OfType<Ambient>().ToList())) {
                childToOpen.RemoveChild(grandchild);
                caller.AddChild(grandchild);
            }
            // Move all processes of 'childToOpen' to 'caller' [cite: 1, 82]
            foreach (Process process in new List<Process>(childToOpen.Processes.OfType<Process>().ToList())) {
                childToOpen.RemoveProcess(process);
                caller.AddProcess(process); // Update process's parent
            }

            // Remove the opened ambient itself [cite: 1, 82]
            caller.RemoveChild(childToOpen);
            Console.WriteLine(callerAmbientName + " opened child: " + childToOpenName + " and dissolved its boundary.");
        } else {
            Console.WriteLine("Open operation failed: " + callerAmbientName + " could not open " + childToOpenName + ". Child not found or ambients locked.");
        }
    }
}`;
        break;
      case "open_blocked":
        codeContent = `
public class OpenOperationBlocked : AbstractAmbient {
    private string callerAmbientName;
    private string childToOpenName;

    public OpenOperationBlocked(string caller, string child, Ambient parent) : base(parent) {
        this.callerAmbientName = caller;
        this.childToOpenName = child;
    }

    public override bool CanExecute() {
        // Operation blocked because child ambient not found or caller/child is locked.
        // Will block until the target ambient is available as a child and unlocked. [cite: 1, 31, 212]
        return false; // Always returns false as it represents a blocked state
    }

    public override void Execute() {
        Console.WriteLine("Operation 'open' blocked for " + callerAmbientName + ": waiting for child ambient " + childToOpenName + " and unlocked state.");
    }
}`;
        break;
      case "lock":
        codeContent = `
public class LockOperation : AbstractAmbient {
    private string targetAmbientName;

    public LockOperation(string target, Ambient parent) : base(parent) {
        this.targetAmbientName = target;
    }

    public override void Execute() {
        // Find the target ambient
        Ambient target = FindAmbient(targetAmbientName);

        if (target != null) {
            target.Lock(); // Set ambient to locked state
            Console.WriteLine("Locked ambient: " + targetAmbientName);
        }
    }
}`;
        break;
      case "release":
        codeContent = `
public class ReleaseOperation : AbstractAmbient {
    private string targetAmbientName;

    public ReleaseOperation(string target, Ambient parent) : base(parent) {
        this.targetAmbientName = target;
    }

    public override void Execute() {
        // Find the target ambient
        Ambient target = FindAmbient(targetAmbientName);

        if (target != null) {
            target.Release(); // Set ambient to unlocked state
            Console.WriteLine("Released ambient: " + targetAmbientName);
            // After releasing, a real system would re-evaluate blocked operations.
        }
    }
}`;
        break;
      case "addProcess":
        codeContent = `
public class AddProcessOperation : AbstractAmbient {
    private string targetAmbientName;
    private string processName;

    public AddProcessOperation(string target, string process, Ambient parent) : base(parent) {
        this.targetAmbientName = target;
        this.processName = process;
    }

    public override void Execute() {
        // Find the target ambient
        Ambient target = FindAmbient(targetAmbientName);

        if (target != null) {
            // Create a new Process instance and add it to the ambient
            Process newProcess = new Process(new Name(processName), target);
            target.AddProcess(newProcess); // Assuming AddProcess method on Ambient

            // In C#, you'd typically start a new thread for the process: [cite: 1, 57]
            // Thread t = new Thread(new ThreadStart(newProcess.Execute));
            // t.Start();

            Console.WriteLine("Added process " + processName + " to ambient: " + targetAmbientName);
        }
    }
}`;
        break;
      case "disconnect":
        codeContent = `
// C# equivalent for Disconnected Agent abstraction [cite: 125, 165, 309]
public class DisconnectOperation : AbstractAmbient {
    private string machineAmbientName;

    public DisconnectOperation(string machineName, Ambient parent) : base(parent) {
        this.machineAmbientName = machineName;
    }

    public override void Execute() {
        // Find the machine ambient to disconnect
        DisconnectedMachineAmbient machine = FindAmbient(machineAmbientName) as DisconnectedMachineAmbient;
        if (machine != null) {
            machine.Disconnect(); // Calls the specific disconnect logic
            Console.WriteLine("Disconnected machine ambient: " + machineAmbientName);
        } else {
            Console.WriteLine("Error: " + machineAmbientName + " is not a DisconnectedMachineAmbient.");
        }
    }
}`;
        break;
      case "reconnect":
        codeContent = `
// C# equivalent for Disconnected Agent abstraction [cite: 125, 165, 311]
public class ReconnectOperation : AbstractAmbient {
    private string machineAmbientName;

    public ReconnectOperation(string machineName, Ambient parent) : base(parent) {
        this.machineAmbientName = machineName;
    }

    public override void Execute() {
        // Find the machine ambient to reconnect
        DisconnectedMachineAmbient machine = FindAmbient(machineAmbientName) as DisconnectedMachineAmbient;
        if (machine != null) {
            machine.Reconnect(); // Calls the specific reconnect logic
            Console.WriteLine("Reconnected machine ambient: " + machineAmbientName);
        } else {
            Console.WriteLine("Error: " + machineAmbientName + " is not a DisconnectedMachineAmbient.");
        }
    }
}`;
        break;
    case "recall":
        codeContent = `
// C# equivalent for Controlled Agent recall (initiated by an Originator/ControlAgent) [cite: 125, 160, 275]
public class RecallAgentOperation : AbstractAmbient {
    private string targetControlledAgentName;
    private string originatorHomeName;

    public RecallAgentOperation(string targetAgent, string originatorHome, Ambient parent) : base(parent) {
        this.targetControlledAgentName = targetAgent;
        this.originatorHomeName = originatorHome;
    }

    public override void Execute() {
        // This operation is typically executed by a ControlAgent.
        // Find or create the ControlAgent if not already present.
        ControlAgentAmbient controlAgent = FindAmbient("ControlAgentFor_" + targetControlledAgentName) as ControlAgentAmbient;
        if (controlAgent == null) {
            // Assume the ControlAgent needs to be created at the originator's home
            Ambient originatorHome = FindAmbient(originatorHomeName);
            if (originatorHome != null) {
                controlAgent = new ControlAgentAmbient(
                    new Name("ControlAgentFor_" + targetControlledAgentName),
                    originatorHome,
                    targetControlledAgentName,
                    originatorHomeName
                );
                originatorHome.AddChild(controlAgent);
                Console.WriteLine("Launched new ControlAgent to recall " + targetControlledAgentName);
            } else {
                Console.WriteLine("Error: Originator home " + originatorHomeName + " not found to launch ControlAgent.");
                return;
            }
        }

        // Trigger the ControlAgent's navigation/recall logic
        // Assuming ControlAgentAmbient has a 'NavigatorProcess'
        controlAgent.Processes.Find(p => p.Name.Value.StartsWith("navigator_")).Execute();
        Console.WriteLine("Initiated recall of " + targetControlledAgentName + " via ControlAgent.");
    }
}`;
        break;
      default:
        // Generic template for unhandled operations or default class structure
        codeContent = `
public abstract class AbstractAmbient {
    public Ambient Parent { get; protected set; } // Parent is always an ambient [cite: 1, 47]
    public bool IsLocked { get; protected set; } // Added for lock/release functionality
    public Name Name { get; protected set; } // Ambient name, added for consistency

    public AbstractAmbient(Ambient p) {
        Parent = p;
        IsLocked = false;
    }

    // CanExecute added to represent capability/pre-condition checks 
    public virtual bool CanExecute() {
        // Default capability check: assumes no specific capabilities needed, only not locked
        return !this.IsLocked; // Can't execute operations if locked
    }

    public abstract void Execute(); // Must be implemented by subclasses [cite: 1, 50]

    protected Ambient FindAmbient(string name) {
        // Helper to find ambient in the global tree
        // In a real C# system, this would typically involve a global registry or recursive search
        // For simulation, assume a global AmbientTree.Find method exists.
        // return AmbientTree.Find(name); // Placeholder for AmbientTree.Find implementation
        return null; // Simplified for this snippet
    }

    public void Lock() { IsLocked = true; }
    public void Release() { IsLocked = false; }
}

public class Process : AbstractAmbient {
    public Process(Name name, Ambient parent) : base(parent) { // Constructor adjusted to match JS
        this.Name = name;
        parent.AddProcess(this); // Add process to its parent ambient [cite: 1, 56]

        // Create a separate thread to execute the process [cite: 1, 57]
        // Thread t = new Thread(new ThreadStart(Execute));
        // t.Start();
    }

    public override void Execute() {
        // Process logic here [cite: 1, 59]
        Console.WriteLine("Executing process " + this.Name.Value + " in ambient " + Parent.Name.Value);
    }
}

public class Ambient : AbstractAmbient, IAmbient { // IAmbient likely for interface contracts [cite: 1, 63]
    public List<AbstractAmbient> Children { get; private set; } // Collection of child ambients and processes [cite: 1, 64]
    public List<Process> Processes { get; private set; } // Explicitly separate processes for clarity

    public Ambient(Name n, Ambient parent) : base(parent) { [cite: 1, 66]
        this.Name = n; [cite: 1, 68]
        this.Children = new List<AbstractAmbient>();
        this.Processes = new List<Process>(); // Initialize processes list
        if (parent != null) { // Root ambient might have null parent
            parent.AddChild(this); // Add ambient to its parent [cite: 1, 69]
        }

        // Start execution in a separate thread for composite ambients [cite: 1, 70]
        // Thread t = new Thread(new ThreadStart(Execute));
        // t.Start();
    }

    public void AddChild(AbstractAmbient p) { Children.Add(p); p.Parent = this; } // Ensure parent reference is set
    public void RemoveChild(AbstractAmbient p) { Children.Remove(p); p.Parent = null; } // Clear parent reference
    public void AddProcess(Process p) { Processes.Add(p); p.Parent = this; } // Add process method
    public void RemoveProcess(Process p) { Processes.Remove(p); p.Parent = null; } // Remove process method

    public void inamb(Name n) { /* Implementation */ } // [cite: 1, 71]
    public void outofamb(Name n) { /* Implementation */ } // [cite: 1, 72]
    public void open(Name n) { /* Implementation */ } // [cite: 1, 73]

    public override void Execute() {
        // For composite ambients, execute is dispatched to all its children [cite: 1, 51, 77]
        // Thus running all the processes in parallel
        foreach (AbstractAmbient child in Children) {
            // Assuming child.Execute() triggers its logic.
            // In C# this would be parallel execution, e.g., Task.Run(() => child.Execute());
            child.Execute();
        }
        foreach (Process process in Processes) { // Also execute internal processes
            process.Execute();
        }
    }
}

// Example Name class (simplified)
public class Name {
    public string Value { get; private set; }
    public Name(string value) { Value = value; }
}

// Example IAmbient interface (simplified)
public interface IAmbient {
    // Defines contracts for ambient-specific operations
}
`;
    }

    codeBox.textContent = codeContent.trim();
}