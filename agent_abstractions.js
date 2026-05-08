/**
 * agent_abstractions.js - Implements the six mobile agent abstractions
 * as formulated in the research paper "Mobile Agent Abstractions: Formulation and Implementation"
 */

/**
 * 1. Autonomous Agent [cite: 125, 158, 236]
 * Itinerary is with the agent, interactions are outward from agent to host.
 * Navigates along a pre-programmed itinerary.
 */
class AutonomousAgent extends Ambient { // Autonomous Agent is an Ambient containing processes
    constructor(name, parent, itinerary = []) {
        super(name, parent, "Autonomous");
        this.itinerary = itinerary;
        this.currentItineraryIndex = 0;
        this.commAmbientName = `comm_${this.name}`; // Standard name for communication ambient [cite: 125, 248]
        this.minerAmbientName = `miner_${this.name}`; // For synchronization [cite: 125, 246, 251]

        // Add a process to drive the autonomous movement
        const navigatorProcess = new AgentProcess(`navigator_${this.name}`, this);
        navigatorProcess.execute = async () => {
            if (this.itinerary.length === 0) {
                console.log(`Autonomous Agent ${this.name} has no itinerary.`);
                this.processes.find(p => p.name === navigatorProcess.name).state = 'completed';
                return;
            }

            const nextHostName = this.itinerary[this.currentItineraryIndex];
            const currentHost = this.parent; // Current host is the ambient's parent

            if (!currentHost) {
                console.error(`Autonomous Agent ${this.name}: No current host detected. Cannot move.`);
                navigatorProcess.state = 'completed';
                return;
            }

            if (currentHost.name === nextHostName) {
                console.log(`${this.name} is already at ${nextHostName}. Skipping move.`);
                this.currentItineraryIndex++;
                if (this.currentItineraryIndex < this.itinerary.length) {
                    navigatorProcess.state = 'ready';
                    setTimeout(() => navigatorProcess.execute(), 1000); // Try next hop after a delay
                } else {
                    console.log(`Autonomous Agent ${this.name} completed its itinerary.`);
                    navigatorProcess.state = 'completed';
                }
                visualize();
                updateHistory();
                updateThreadVisualization();
                return;
            }

            console.log(`${this.name} attempting to move from ${currentHost.name} to ${nextHostName}`);

            // Simulate 'out N0'
            const movedOut = this.out(currentHost.name); // Agent ambient moves out of current host [cite: 125, 239]
            if (!movedOut) {
                console.log(`Autonomous Agent ${this.name} blocked trying to exit ${currentHost.name}.`);
                navigatorProcess.block(`waiting to exit ${currentHost.name}`);
                showEnhancedNotification("Agent Blocked", `${this.name} blocked trying to exit ${currentHost.name}`, "error");
                visualize();
                updateHistory();
                updateThreadVisualization();
                return;
            }
            showEnhancedNotification("Agent Move", `${this.name} exited ${currentHost.name}`, "info");

            this.name = "transit"; // Agent changes name to transit [cite: 125, 242]
            this.operation = "out"; // Mark operation on the agent ambient itself
            this.lastModified = Date.now();
            visualize(); // Update visualization immediately after move
            updateHistory();
            updateThreadVisualization();

            // Simulate 'in N1'
            // Need to find the target host ambient at the root level (assuming hosts are direct children of root)
            const targetHost = findAmbient(nextHostName);
            if (!targetHost || targetHost.isLocked) {
                 console.log(`Autonomous Agent ${this.name} blocked trying to enter ${nextHostName} (target not found or locked).`);
                 navigatorProcess.block(`waiting to enter ${nextHostName} (target not found or locked)`);
                 showEnhancedNotification("Agent Blocked", `${this.name} blocked trying to enter ${nextHostName}`, "error");
                 visualize();
                 updateHistory();
                 updateThreadVisualization();
                 return;
            }

            const movedIn = this.in(nextHostName); // Agent ambient moves into next target host [cite: 125, 239]
            if (!movedIn) {
                console.log(`Autonomous Agent ${this.name} blocked trying to enter ${nextHostName}.`);
                navigatorProcess.block(`waiting to enter ${nextHostName}`);
                showEnhancedNotification("Agent Blocked", `${this.name} blocked trying to enter ${nextHostName}`, "error");
                visualize();
                updateHistory();
                updateThreadVisualization();
                return;
            }
            showEnhancedNotification("Agent Move", `${this.name} entered ${nextHostName}`, "success");

            this.name = `Ain${nextHostName}`; // Change name to host-specific [cite: 125, 244]
            this.operation = "in"; // Mark operation on the agent ambient itself
            this.lastModified = Date.now();
            visualize(); // Update visualization after entering new host
            updateHistory();
            updateThreadVisualization();

            // Simulate outward interaction: open comm ambient [cite: 125, 248-254]
            // This is a simplified simulation of the "comm[out AinN1|...|miner[...in AinN1]]" process.
            // It implies the host is "listening" to open this comm ambient.
            console.log(`${this.name} simulating outward interaction on ${nextHostName}.`);
            const commAmbient = new Ambient(this.commAmbientName, this); // Create comm ambient within agent
            const minerProcess = new Process(this.minerAmbientName, commAmbient);
            commAmbient.addProcess(minerProcess); // Miner process within comm

            // In a true Ambient Calculus reduction, the host would have 'open comm' [cite: 125, 252]
            // For simulation, we assume the agent can orchestrate the interaction or the host immediately acts.
            // Here, we simulate the host opening it if capable
            const hostAmbient = findAmbient(nextHostName); // The current host where the agent just arrived
            if (hostAmbient && hostAmbient.open(commAmbient.name)) { // Host opens the comm ambient
                 console.log(`Autonomous Agent ${this.name} completed interaction on ${nextHostName} (host opened comm).`);
                 showEnhancedNotification("Agent Interaction", `${this.name} interacted with ${nextHostName}`, "info");
            } else {
                 console.warn(`Autonomous Agent ${this.name} failed to complete interaction (host could not open comm).`);
                 showEnhancedNotification("Agent Warning", `${this.name} failed to interact with ${nextHostName}`, "warning");
            }
            visualize();
            updateHistory();
            updateThreadVisualization();

            this.currentItineraryIndex++;
            if (this.currentItineraryIndex < this.itinerary.length) {
                navigatorProcess.state = 'ready'; // Ready for next hop
                setTimeout(() => navigatorProcess.execute(), 1500); // Schedule next move
            } else {
                console.log(`Autonomous Agent ${this.name} completed its itinerary.`);
                navigatorProcess.state = 'completed';
                showEnhancedNotification("Itinerary Complete", `${this.name} finished its journey.`, "success");
            }
        };
        this.addProcess(navigatorProcess);
    }
}

/**
 * 2. Messenger Agent [cite: 125, 159, 257]
 * Itinerary decided by hosts, interactions are inward from hosts to agent.
 * Allows hosts to probe its content and forward it.
 */
class MessengerAgentAmbient extends Ambient { // Messenger is fundamentally an Ambient with specific behaviors
    constructor(name, parent) {
        super(name, parent, "Messenger");
        this.canBeProbed = true;
        this.canBeForwarded = true;
        this.currentItinerary = []; // Can be updated by hosts
        this.currentItineraryIndex = 0;

        // Add a 'capability' ambient that allows hosts to inject 'probe' ambients [cite: 125, 260]
        // This ambient will release an 'in' capability to the host.
        const capabilityAmbient = new Ambient(`capability_${this.name}`, this);
        this.addChild(capabilityAmbient);
        const capabilityProcess = new Process(`capProcess_${this.name}`, capabilityAmbient);
        capabilityProcess.execute = () => {
            // This process conceptually outputs an 'in this.name' capability [cite: 125, 262]
            console.log(`Messenger Agent ${this.name} offers 'in' capability for probing.`);
            // In a real reduction, a host process 'open capability' would release the 'in' cap.
            // For simulation, we just state the capability is "available" and the host needs to know to use it.
            // We can add a simulated "probe" mechanism triggered by host.
            capabilityProcess.state = 'completed'; // One-time conceptual execution
        };
        capabilityAmbient.addProcess(capabilityProcess);

        // Process to handle incoming 'dest' ambient for forwarding [cite: 125, 268-269]
        // The process 'D' from the host would insert 'dest' ambient with itinerary.
        const forwardHandlerProcess = new Process(`forwardHandler_${this.name}`, this);
        forwardHandlerProcess.execute = async () => {
            console.log(`Messenger Agent ${this.name} is waiting for forwarding instructions (dest ambient).`);
            // This process would typically poll or react to a 'dest_agent_X' ambient entering it.
            // For simulation, we can periodically check for 'dest_agent_X' children.
            forwardHandlerProcess.state = 'running'; // Keep running
            setInterval(() => {
                const destAmbient = this.children.find(c => c.name.startsWith('dest_'));
                if (destAmbient) {
                    console.log(`Messenger Agent ${this.name} found forwarding instruction: ${destAmbient.name}`);
                    // Simulate consuming the dest ambient and updating itinerary
                    // For demo, assume destAmbient.name format is "dest_HostA_HostB"
                    const itineraryPart = destAmbient.name.substring(5); // Remove "dest_" prefix
                    this.currentItinerary = itineraryPart.split('_').filter(s => s !== '');
                    this.currentItineraryIndex = 0;
                    this.removeChild(destAmbient); // Consume the instruction
                    visualize();
                    showEnhancedNotification("Agent Forwarded", `${this.name} received forwarding instructions: ${this.currentItinerary.join(' -> ')}.`, "info");
                    // Now, the MessengerAgent can behave like an AutonomousAgent with this itinerary
                    // Trigger the internal navigation logic if not already running
                    this.startForwardingNavigation();
                }
            }, 1000); // Check every second
        };
        this.addProcess(forwardHandlerProcess);
    }

    startForwardingNavigation() {
        if (this.currentItinerary.length === 0) {
            console.log(`Messenger Agent ${this.name} has no itinerary to follow.`);
            return;
        }
        if (this.forwardingNavigator && this.forwardingNavigator.state === 'running') {
            console.log(`Messenger Agent ${this.name} already navigating.`);
            return;
        }

        this.forwardingNavigator = new AgentProcess(`forwardingNavigator_${this.name}`, this);
        this.forwardingNavigator.execute = async () => {
            const nextHostName = this.currentItinerary[this.currentItineraryIndex];
            const currentHost = this.parent;

            if (!currentHost || currentHost.name === nextHostName) {
                console.log(`Messenger Agent ${this.name} skipping move to ${nextHostName} (already there or no host).`);
                this.currentItineraryIndex++;
                if (this.currentItineraryIndex < this.currentItinerary.length) {
                    this.forwardingNavigator.state = 'ready';
                    setTimeout(() => this.forwardingNavigator.execute(), 1000);
                } else {
                    console.log(`Messenger Agent ${this.name} completed forwarding itinerary.`);
                    this.forwardingNavigator.state = 'completed';
                    showEnhancedNotification("Forwarding Complete", `${this.name} finished its forwarded journey.`, "success");
                }
                visualize(); updateHistory(); updateThreadVisualization();
                return;
            }

            console.log(`Messenger Agent ${this.name} attempting to move from ${currentHost.name} to ${nextHostName} (forwarding).`);

            const movedOut = this.out(currentHost.name);
            if (!movedOut) {
                this.forwardingNavigator.block(`waiting to exit ${currentHost.name} for forwarding`);
                showEnhancedNotification("Forwarding Blocked", `${this.name} blocked exiting ${currentHost.name}`, "error");
                visualize(); updateHistory(); updateThreadVisualization();
                return;
            }
            showEnhancedNotification("Forwarding Move", `${this.name} exited ${currentHost.name}`, "info");
            visualize(); updateHistory(); updateThreadVisualization();

            const targetHost = findAmbient(nextHostName);
            if (!targetHost || targetHost.isLocked) {
                this.forwardingNavigator.block(`waiting to enter ${nextHostName} (target not found or locked) for forwarding`);
                showEnhancedNotification("Forwarding Blocked", `${this.name} blocked entering ${nextHostName}`, "error");
                visualize(); updateHistory(); updateThreadVisualization();
                return;
            }

            const movedIn = this.in(nextHostName);
            if (!movedIn) {
                this.forwardingNavigator.block(`waiting to enter ${nextHostName} for forwarding`);
                showEnhancedNotification("Forwarding Blocked", `${this.name} blocked entering ${nextHostName}`, "error");
                visualize(); updateHistory(); updateThreadVisualization();
                return;
            }
            showEnhancedNotification("Forwarding Move", `${this.name} entered ${nextHostName}`, "success");
            visualize(); updateHistory(); updateThreadVisualization();

            this.currentItineraryIndex++;
            if (this.currentItineraryIndex < this.currentItinerary.length) {
                this.forwardingNavigator.state = 'ready';
                setTimeout(() => this.forwardingNavigator.execute(), 1500);
            } else {
                console.log(`Messenger Agent ${this.name} completed forwarding itinerary.`);
                this.forwardingNavigator.state = 'completed';
                showEnhancedNotification("Forwarding Complete", `${this.name} finished its forwarded journey.`, "success");
            }
        };
        this.addProcess(this.forwardingNavigator); // Add to its own processes
        this.forwardingNavigator.execute(); // Start immediately
    }
}

/**
 * 3. Controlled Agent [cite: 125, 160, 275]
 * Itinerary is controllable by originator. Originator sends a ControlAgent to recall.
 */
class ControlledAgentAmbient extends Ambient {
    constructor(name, parent) {
        super(name, parent, "Controlled");
        this.isRecalled = false; // Flag to indicate if it's being recalled

        // Process to react to the 'capsule' ambient from the controller [cite: 125, 279]
        const recallHandlerProcess = new Process(`recallHandler_${this.name}`, this);
        recallHandlerProcess.execute = () => {
            console.log(`Controlled Agent ${this.name} is waiting for recall signal (capsule).`);
            recallHandlerProcess.state = 'running'; // Keep running
            setInterval(() => {
                const capsuleAmbient = this.children.find(c => c.name.startsWith('capsule_'));
                if (capsuleAmbient && !this.isRecalled) {
                    console.log(`Controlled Agent ${this.name} detected capsule. Preparing for recall.`);
                    this.isRecalled = true;
                    // The ControlledAgent's own processes might be blocked by its internal capsule logic.
                    // Here, we simulate acknowledging the capsule. The ControlAgent orchestrates the actual move.
                    showEnhancedNotification("Recall Initiated", `${this.name} is now being recalled.`, "info");
                    visualize();
                    updateHistory();
                    updateThreadVisualization();
                    recallHandlerProcess.state = 'completed'; // This specific handler process completes
                }
            }, 500);
        };
        this.addProcess(recallHandlerProcess);
    }
}

/**
 * The ControlAgent is an Ambient that orchestrates the recall [cite: 125, 276]
 */
class ControlAgentAmbient extends Ambient {
    constructor(name, parent, targetAgentName, originatorHomeName) {
        super(name, parent, "ControlAgent");
        this.targetAgentName = targetAgentName;
        this.originatorHomeName = originatorHomeName; // Name of the originator's home ambient (e.g., "root")
        this.phase = 'navigating'; // navigating, encapsulating, returning

        const navigatorProcess = new AgentProcess(`navigator_${this.name}`, this);
        navigatorProcess.execute = async () => {
            if (this.state === 'completed') return; // If control agent already completed, do nothing.

            this.state = 'running';
            console.log(`Control Agent ${this.name}: Navigating to find ${targetAgentName}.`);
            const targetA = findAmbient(this.targetAgentName);

            if (!targetA) {
                console.log(`Control Agent ${this.name}: Target ${targetAgentName} not found. Retrying.`);
                navigatorProcess.state = 'ready';
                setTimeout(() => navigatorProcess.execute(), 1000); // Retry after delay
                return;
            }

            const targetHost = targetA.parent;
            const currentHost = this.parent;

            if (!targetHost || !currentHost) {
                console.error(`Control Agent ${this.name}: Invalid host environment.`);
                navigatorProcess.state = 'completed';
                return;
            }

            if (currentHost.name === targetHost.name) {
                // ControlAgent is on the same host as the ControlledAgent
                console.log(`Control Agent ${this.name} is on same host as ${targetAgentName} (${currentHost.name}). Attempting to enter ${targetAgentName}.`);
                const successIn = this.in(this.targetAgentName); // ControlAgent enters target [cite: 125, 282]
                if (successIn) {
                    this.phase = 'encapsulating';
                    console.log(`Control Agent ${this.name} entered ${this.targetAgentName}. Starting encapsulation.`);
                    showEnhancedNotification("Control Agent In", `${this.name} entered ${this.targetAgentName}.`, "info");
                    visualize(); updateHistory(); updateThreadVisualization();
                    this.processes.find(p => p.name.startsWith('encapsulator_')).execute();
                    navigatorProcess.state = 'completed'; // Navigator done
                } else {
                    navigatorProcess.block(`cannot enter ${this.targetAgentName}`);
                    showEnhancedNotification("Control Blocked", `${this.name} blocked entering ${this.targetAgentName}`, "error");
                    visualize(); updateHistory(); updateThreadVisualization();
                    setTimeout(() => navigatorProcess.execute(), 1000); // Retry
                }
            } else {
                // ControlAgent needs to move to target's host
                console.log(`Control Agent ${this.name}: ${targetAgentName} is on ${targetHost.name}. Simulating move to that host.`);
                // Simulate 'out' current host
                const movedOut = this.out(currentHost.name);
                if (!movedOut) {
                    navigatorProcess.block(`cannot exit ${currentHost.name} to reach target host`);
                    showEnhancedNotification("Control Blocked", `${this.name} blocked exiting ${currentHost.name}`, "error");
                    visualize(); updateHistory(); updateThreadVisualization();
                    setTimeout(() => navigatorProcess.execute(), 1000); // Retry
                    return;
                }
                showEnhancedNotification("Control Agent Move", `${this.name} exited ${currentHost.name}.`, "info");
                visualize(); updateHistory(); updateThreadVisualization();

                // Simulate 'in' target host
                const movedIn = this.in(targetHost.name);
                if (!movedIn) {
                    navigatorProcess.block(`cannot enter ${targetHost.name} to reach target agent`);
                    showEnhancedNotification("Control Blocked", `${this.name} blocked entering ${targetHost.name}`, "error");
                    visualize(); updateHistory(); updateThreadVisualization();
                    setTimeout(() => navigatorProcess.execute(), 1000); // Retry
                    return;
                }
                showEnhancedNotification("Control Agent Move", `${this.name} entered ${targetHost.name}.`, "info");
                visualize(); updateHistory(); updateThreadVisualization();

                navigatorProcess.state = 'ready'; // Re-run to attempt 'in' as sibling on next cycle
                setTimeout(() => navigatorProcess.execute(), 1000);
            }
        };
        this.addProcess(navigatorProcess);

        const encapsulatorProcess = new AgentProcess(`encapsulator_${this.name}`, this);
        encapsulatorProcess.execute = async () => {
            if (this.phase !== 'encapsulating') return;
            this.state = 'running';
            console.log(`Control Agent ${this.name}: Encapsulating ${this.targetAgentName}.`);

            const targetA = findAmbient(this.targetAgentName);
            if (!targetA || !targetA.isRecalled) { // Check if target is ready for recall (i.e., capsule found it)
                console.log(`Capsule waiting for ${this.targetAgentName} to be ready for recall.`);
                encapsulatorProcess.state = 'ready';
                setTimeout(() => encapsulatorProcess.execute(), 500);
                return;
            }

            // Create the 'capsule' ambient *inside* this ControlAgent [cite: 125, 282]
            const capsule = new Ambient(`capsule_${this.targetAgentName}`, this);
            this.addChild(capsule); // Add capsule as child of ControlAgent
            console.log(`Capsule ${capsule.name} created inside ${this.name}.`);
            visualize();
            updateHistory();
            updateThreadVisualization();

            // Simulate the ControlledAgent entering the capsule, and then capsule & ControlledAgent moving home
            // This is a simplified direct transport, abstracting the complex reduction steps [cite: 125, 282-283]
            const currentControlledAgentHost = targetA.parent;

            if (currentControlledAgentHost) {
                 // First, ControlledAgent moves into the capsule
                 // This requires the capsule to be a sibling of the ControlledAgent
                 // Since ControlAgent entered ControlledAgent, capsule is a child of ControlAgent, and ControlAgent is child of ControlledAgent
                 // This implies a complex sequence of out/in to get capsule and ControlledAgent as siblings.
                 // For simplified simulation, we directly manipulate hierarchy to reflect final state.

                // ControlledAgent leaves its current parent
                if (targetA.parent) targetA.parent.removeChild(targetA);
                // Capsule leaves its current parent (ControlAgent)
                if (capsule.parent) capsule.parent.removeChild(capsule);

                // Both ControlledAgent and Capsule now become children of the Originator's home
                const originatorHome = findAmbient(this.originatorHomeName);
                if (originatorHome) {
                    originatorHome.addChild(targetA);
                    targetA.parent = originatorHome;
                    targetA.operation = "transported_home";
                    targetA.lastMoved = Date.now();
                    targetA.lastModified = Date.now();
                    targetA.isRecalled = false; // Reset state
                    targetA.isBlocked = false; // Unblock if it was blocked
                    getAllProcesses(targetA).forEach(p => p.unblock(`recalled to ${originatorHome.name}`));

                    originatorHome.addChild(capsule);
                    capsule.parent = originatorHome;
                    capsule.operation = "transported_home";
                    capsule.lastModified = Date.now();

                    console.log(`Controlled Agent ${this.targetAgentName} and Capsule successfully recalled to ${this.originatorHomeName}.`);
                    showEnhancedNotification("Agent Recalled", `${this.targetAgentName} returned to ${this.originatorHomeName}!`, "success");

                    // ControlAgent finishes its task and removes itself (or completes its process)
                    if (this.parent) {
                        this.parent.removeChild(this); // Remove ControlAgent itself
                    }

                    this.phase = 'completed';
                    encapsulatorProcess.state = 'completed';
                    showEnhancedNotification("Control Agent Complete", `${this.name} completed recall operation.`, "success");
                } else {
                    console.error(`Originator home ${this.originatorHomeName} not found for recall.`);
                    encapsulatorProcess.state = 'blocked';
                    showEnhancedNotification("Recall Failed", `Originator home ${this.originatorHomeName} not found.`, "error");
                }
            } else {
                console.error(`Controlled Agent ${this.targetAgentName} has no valid parent for recall.`);
                encapsulatorProcess.state = 'blocked';
                showEnhancedNotification("Recall Failed", `Controlled Agent has no valid parent.`, "error");
            }

            visualize();
            updateHistory();
            updateThreadVisualization();
        };
        this.addProcess(encapsulatorProcess);
    }
}


/**
 * 4. Greedy Agent [cite: 125, 160, 290]
 * Dynamic and autonomous, outward interactions. Inspects its host environment to decide its itinerary.
 */
class GreedyAgent extends Ambient { // Greedy Agent is an Ambient
    constructor(name, parent) {
        super(name, parent, "Greedy");
        this.checkInterval = 2000; // Check host load every 2 seconds
        this.type = "Greedy";

        const loadMonitorProcess = new AgentProcess(`loadMonitor_${this.name}`, this);
        loadMonitorProcess.execute = () => {
            loadMonitorProcess.state = 'running'; // Keep running
            setInterval(async () => {
                if (loadMonitorProcess.state === 'blocked' || loadMonitorProcess.state === 'completed') return;

                const currentHost = this.parent;
                if (!currentHost) {
                    console.log(`Greedy Agent ${this.name} is not in a host. Cannot monitor load.`);
                    return;
                }

                // Simulate assigning a 'load' property to Host ambients
                // In a real system, this would be a real metric.
                // For demonstration, randomly assign 'high' or 'low' load.
                if (!currentHost.load || Math.random() < 0.2) { // Periodically change load
                    currentHost.load = Math.random() > 0.5 ? 'high' : 'low';
                    console.log(`Host ${currentHost.name} load updated to: ${currentHost.load}`);
                }

                console.log(`Greedy Agent ${this.name} on ${currentHost.name} detected host load: ${currentHost.load}`);

                if (currentHost.load === 'high') {
                    console.log(`Greedy Agent ${this.name} deciding to move due to high load.`);
                    // Find other 'Host' ambients that are 'low' load (simulated)
                    const potentialTargets = findAllAmbients("Host");
                    const lighterHost = potentialTargets.find(h => h.name !== currentHost.name && h.load === 'low' && !h.isLocked);

                    if (lighterHost) {
                        console.log(`Greedy Agent ${this.name} attempting to move to ${lighterHost.name}.`);
                        loadMonitorProcess.state = 'blocked'; // Block monitor while attempting move

                        // Simulate 'out' of current host and 'in' to lighter host
                        const movedOut = this.out(currentHost.name);
                        if (movedOut) {
                            visualize(); updateHistory(); updateThreadVisualization();
                            showEnhancedNotification("Greedy Move", `${this.name} exited ${currentHost.name}.`, "info");
                            const movedIn = this.in(lighterHost.name);
                            if (movedIn) {
                                console.log(`Greedy Agent ${this.name} successfully moved to ${lighterHost.name}.`);
                                showEnhancedNotification("Greedy Move", `${this.name} moved to lighter host ${lighterHost.name}`, "success");
                                loadMonitorProcess.state = 'running'; // Resume monitoring
                            } else {
                                console.log(`Greedy Agent ${this.name} blocked entering ${lighterHost.name}.`);
                                loadMonitorProcess.block(`entering ${lighterHost.name}`); // Re-block if new move fails
                                showEnhancedNotification("Greedy Blocked", `${this.name} blocked entering ${lighterHost.name}.`, "error");
                            }
                        } else {
                            console.log(`Greedy Agent ${this.name} blocked exiting ${currentHost.name}.`);
                            loadMonitorProcess.block(`exiting ${currentHost.name}`); // Re-block if move fails
                            showEnhancedNotification("Greedy Blocked", `${this.name} blocked exiting ${currentHost.name}.`, "error");
                        }
                        visualize(); updateHistory(); updateThreadVisualization();
                    } else {
                        console.log(`Greedy Agent ${this.name} found no lighter host. Will retry.`);
                        showEnhancedNotification("Greedy Info", `${this.name} found no lighter host, will retry.`, "info");
                        loadMonitorProcess.state = 'running'; // Continue monitoring from current host
                    }
                } else {
                     console.log(`Greedy Agent ${this.name} on ${currentHost.name} remains due to low load.`);
                     loadMonitorProcess.state = 'running'; // Ensure it's running
                }
            }, this.checkInterval);
        };
        this.addProcess(loadMonitorProcess);
    }
}

/**
 * 5. Phoenix Agent [cite: 125, 164, 297]
 * A clone of an agent deemed as failed. Monitoring by originator.
 * This is the Monitored Agent.
 */
class MonitoredAgentAmbient extends Ambient { // The agent that is monitored
    constructor(name, parent, originatorName) {
        super(name, parent, "Monitored");
        this.originatorName = originatorName;
        this.signalInterval = 5000; // Send signal every 5 seconds [cite: 125, 298]
        this.signalAmbientName = `signal_from_${this.name}`; // Name for the signal ambient

        const cabinmanProcess = new Process(`cabinman_${this.name}`, this);
        cabinmanProcess.execute = () => {
            cabinmanProcess.state = 'running'; // Keep running
            cabinmanProcess.intervalId = setInterval(() => { // Store ID to clear later
                if (this.processes.find(p => p.name === cabinmanProcess.name)?.state === 'completed') {
                    clearInterval(cabinmanProcess.intervalId);
                    return;
                }
                // Create a 'signal' ambient within this agent [cite: 125, 302]
                const signalAmbient = new Ambient(this.signalAmbientName, this);
                console.log(`Monitored Agent ${this.name} generating signal: ${signalAmbient.name}`);

                // Simulate the signal ambient moving to the originator [cite: 125, 302]
                // This is a simplified direct transfer to the originator's children for detection.
                const originatorAmbient = findAmbient(this.originatorName);
                if (originatorAmbient) {
                    // Remove signal from current parent (MonitoredAgent)
                    this.removeChild(signalAmbient);
                    // Add signal directly to originator as a child
                    originatorAmbient.addChild(signalAmbient);
                    signalAmbient.parent = originatorAmbient;
                    console.log(`Signal from ${this.name} arrived at Originator ${this.originatorName}.`);
                    signalAmbient.isEphemeral = true; // Mark as temporary for clean-up by monitor
                    signalAmbient.operation = "signal";
                    signalAmbient.lastModified = Date.now();
                    visualize();
                    updateHistory();
                    updateThreadVisualization();
                } else {
                    console.warn(`Originator ${this.originatorName} not found for ${this.name} signal.`);
                }
            }, this.signalInterval);
        };
        this.addProcess(cabinmanProcess);
    }
}

class PhoenixMonitorProcess extends Process { // The process at the originator
    constructor(name, ambient, monitoredAgentName, timeout = 7000) { // Timeout slightly longer than signal interval [cite: 125, 298-300]
        super(name, ambient);
        this.monitoredAgentName = monitoredAgentName;
        this.timeout = timeout;
        this.lastSignalTime = Date.now(); // Track last received signal time
        this.isMonitoring = false;
        this.type = "Phoenix Monitor";
    }

    execute() {
        if (this.isMonitoring) return;
        this.isMonitoring = true;
        this.state = 'running';
        console.log(`Phoenix Monitor for ${this.monitoredAgentName} started at ${this.ambient.name}.`);

        // Periodically check for signals [cite: 125, 298]
        this.intervalId = setInterval(() => {
            const signalAmbientNamePattern = `signal_from_${this.monitoredAgentName}`;
            // Check if there are any signal ambients from the monitored agent recently received by this ambient
            const recentSignal = this.ambient.children.find(child =>
                child.name.startsWith(signalAmbientNamePattern) && (Date.now() - child.lastModified) < this.timeout
            );

            if (recentSignal) {
                this.lastSignalTime = Date.now();
                // "Consume" the signal by removing it (simulating 'in signal' then 'be recd') [cite: 125, 304-305]
                this.ambient.removeChild(recentSignal);
                console.log(`Phoenix Monitor received signal from ${this.monitoredAgentName}.`);
                visualize(); // Update visualization to remove consumed signal
                updateHistory();
                updateThreadVisualization();
            } else if ((Date.now() - this.lastSignalTime) > this.timeout) {
                // No recent signal, launch phoenix [cite: 125, 300]
                console.warn(`No signal from ${this.monitoredAgentName}. Launching Phoenix!`);
                this.launchPhoenix();
                this.lastSignalTime = Date.now(); // Reset to prevent multiple launches immediately
            }
        }, this.timeout / 2); // Check frequency (e.g., half the timeout)
    }

    launchPhoenix() {
        // Create a new instance (clone) of the MonitoredAgent [cite: 125, 297]
        // This is a new ambient instance, conceptually a clone.
        const phoenixName = `${this.monitoredAgentName}_Phoenix_${Date.now() % 1000}`; // Unique name for phoenix
        const phoenixAmbient = new MonitoredAgentAmbient(phoenixName, this.ambient, this.ambient.name);
        showEnhancedNotification("Phoenix Launched", `Phoenix agent "${phoenixName}" for "${this.monitoredAgentName}" launched!`, "warning");
        visualize();
        updateHistory();
        updateThreadVisualization();
    }
}


/**
 * 6. Disconnected Agent [cite: 125, 165, 309]
 * A machine leaves or joins the system dynamically.
 * Modeled by an ambient that changes its name to a secret value when disconnected.
 */
class DisconnectedMachineAmbient extends Ambient {
    constructor(name, parent) {
        super(name, parent, "Disconnected Machine");
        this.originalName = name;
        this.isDisconnected = false;
        this.secretName = `_disconnected_${this.originalName}_${Math.random().toString(36).substring(2, 7)}`; // Unique secret name
    }

    /**
     * Disconnects the machine ambient [cite: 125, 309]
     * Changes its name to a "secret" value to prevent external interaction.
     */
    disconnect() {
        if (this.isDisconnected) return;
        this.isDisconnected = true;
        // Change name to a secret value [cite: 125, 309]
        this.name = this.secretName;
        this.operation = "disconnect";
        this.lastModified = Date.now();
        console.log(`Machine Ambient ${this.originalName} is now disconnected (name: ${this.name}).`);
        showEnhancedNotification("Disconnected", `Machine "${this.originalName}" is now disconnected.`, "info");
        // Update all processes within this ambient to be blocked [cite: 125, 310, 338]
        this.updateInternalProcessStates('blocked', 'machine disconnected');
        visualize();
        updateHistory();
        updateThreadVisualization();
    }

    /**
     * Reconnects the machine ambient [cite: 125, 311]
     * Restores its original name, allowing external interaction.
     */
    reconnect() {
        if (!this.isDisconnected) return;
        this.isDisconnected = false;
        this.name = this.originalName; // Restore original name [cite: 125, 311]
        this.operation = "reconnect";
        this.lastModified = Date.now();
        console.log(`Machine Ambient ${this.originalName} is now reconnected.`);
        showEnhancedNotification("Reconnected", `Machine "${this.originalName}" is now reconnected.`, "success");
        // Update all processes within this ambient to be ready/running [cite: 125, 340]
        this.updateInternalProcessStates('ready', 'machine reconnected');
        visualize();
        updateHistory();
        updateThreadVisualization();
        // After reconnection, attempt to process any blocked operations that might now be possible
        checkAndProcessBlockedOperations();
    }

    /**
     * Helper to update states of processes within this ambient and its children
     * @param {string} newState - The state to set ('ready', 'blocked')
     * @param {string} reason - Reason for state change
     * @param {Ambient} currentAmbient - The ambient to start traversal from (for recursion)
     */
    updateInternalProcessStates(newState, reason, currentAmbient = this) {
        currentAmbient.processes.forEach(p => {
            if (p.state !== 'completed') { // Only change if not already completed
                p.state = newState;
                if (newState === 'blocked') {
                    p.block(reason);
                } else {
                    p.unblock();
                }
            }
        });
        currentAmbient.children.forEach(child => {
            this.updateInternalProcessStates(newState, reason, child); // Recurse for children
        });
    }

    // Override in/out methods to prevent external movement when disconnected [cite: 125, 310]
    // These only prevent _this_ machine ambient from moving, or other ambients from interacting with it _from outside_.
    // Internal ambients/processes still try to move/operate, but their operations will fail
    // if they involve crossing this disconnected ambient's boundary.
    in(targetName) {
        if (this.isDisconnected) {
            console.log(`Ambient ${this.name} blocked: disconnected, cannot enter external ambient.`);
            this.isBlocked = true; // This ambient itself is blocked from moving 'in'
            this.operation = "in";
            this.lastModified = Date.now();
            return false;
        }
        return super.in(targetName);
    }

    out(parentName) {
        if (this.isDisconnected) {
            console.log(`Ambient ${this.name} blocked: disconnected, cannot exit.`);
            this.isBlocked = true; // This ambient itself is blocked from moving 'out'
            this.operation = "out";
            this.lastModified = Date.now();
            return false;
        }
        return super.out(parentName);
    }

    // Open operation check - a disconnected machine cannot be opened from outside
    open(childName) {
        if (this.isDisconnected) {
            console.log(`Ambient ${this.name} blocked: disconnected, cannot be opened externally.`);
            this.isBlocked = true;
            this.operation = "open";
            this.lastModified = Date.now();
            return false;
        }
        return super.open(childName);
    }
}