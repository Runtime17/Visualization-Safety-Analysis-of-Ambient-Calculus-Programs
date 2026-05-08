/**
 * ui.js - Handles UI interactions and notifications
 */

/**
 * Update the history panel with the list of executed operations
 */
function updateHistory() {
    const historyList = document.getElementById("historyList");
    historyList.innerHTML = "";

    history.forEach((item, index) => {
      const historyItem = document.createElement("div");
      historyItem.className = "history-item";

      const badgeColor = item.blocked ? "bg-red-500" : operationColors[item.operation] || "bg-gray-500";
      const badgeText = item.blocked ? `${item.operation} (Blocked)` : item.operation;
      
      // Get the actual ambient type if it's a 'create' operation, or look up the current type
      let typeInfo = '';
      if (item.operation === 'create' && item.type) {
          typeInfo = `(${item.type})`;
      } else {
          const ambientInstance = findAmbient(item.target);
          if (ambientInstance && ambientInstance.type && ambientInstance.type !== 'Ambient') {
              typeInfo = `(${ambientInstance.type})`;
          }
      }

      historyItem.innerHTML = `
        <div class="flex items-center justify-between">
          <div class="step-number">Step ${index + 1}</div>
          <span class="operation-badge text-white ${badgeColor}">${badgeText}</span>
        </div>
        <div class="target-info">
          Target: ${item.target} ${typeInfo}${item.value ? `, Value: ${item.value}` : ""}
        </div>
      `;

      historyItem.addEventListener("click", () => {
        // Optionally implement history navigation
        showEnhancedNotification("History", `Clicked on step ${index + 1}: ${item.operation}`, "info");
      });

      historyList.appendChild(historyItem);
    });
}

/**
 * Display an enhanced notification
 * @param {string} title - Notification title
 * @param {string} message - Notification message
 * @param {string} type - Notification type ('success', 'error', 'info', 'warning')
 */
function showEnhancedNotification(title, message, type = "info") {
    let container = document.getElementById("notification-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "notification-container";
      container.style.position = "fixed";
      container.style.top = "20px";
      container.style.right = "20px";
      container.style.zIndex = "1000";
      container.style.display = "flex";
      container.style.flexDirection = "column";
      container.style.gap = "10px";
      document.body.appendChild(container);
    }

    const notification = document.createElement("div");
    const notificationClassMap = {
        "success": "notification-success",
        "error": "notification-error",
        "info": "notification-info",
        "warning": "notification-warning"
    };
    notification.className = `notification ${notificationClassMap[type] || notificationClassMap.info}`;

    let iconSvg;
    switch (type) {
        case "success": iconSvg = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>`; break;
        case "error": iconSvg = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>`; break;
        case "warning": iconSvg = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>`; break;
        case "info":
        default: iconSvg = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`; break;
    }

    notification.innerHTML = `
      <div class="notification-icon">${iconSvg}</div>
      <div class="notification-content">
        <div class="notification-title">${title}</div>
        <div class="notification-message">${message}</div>
      </div>
    `;

    container.appendChild(notification);

    setTimeout(() => {
      notification.remove();
    }, 3000);
}

// Helper functions (collectAmbientNames, etc.) from original ui.js can remain in data.js or be removed if unused.
// getSiblingOrChildrenNames and executeTargetedOperation are used by the context menu logic.

/**
 * Gets names of valid targets for `in` (siblings) or `open` (children) operations.
 * @param {string} nodeName - The name of the ambient initiating the operation.
 * @param {string} operation - The operation type ('in' or 'open').
 * @returns {Array<string>} List of valid target ambient names.
 */
function getSiblingOrChildrenNames(nodeName, operation) {
    const node = findAmbient(nodeName);
    if (!node) return [];

    if (operation === 'in') {
        const parent = node.parent;
        if (!parent) return []; // Root has no siblings

        return parent.children
            .filter(child => child.name !== nodeName && !child.isLocked) // Exclude self and locked siblings
            .map(child => child.name);
    } else if (operation === 'open') {
        // For 'open', the node itself is the parent, and it wants to open its child
        return (node.children || [])
            .filter(child => !child.isLocked) // Only show unlocked children
            .map(child => child.name);
    }
    return [];
}

/**
 * Executes a targeted operation (like 'in' or 'open') after user selects a target.
 * @param {string} operation - The operation type.
 * @param {string} nodeName - The name of the ambient performing the operation.
 * @param {string} targetName - The name of the selected target ambient.
 */
function executeTargetedOperation(operation, nodeName, targetName) {
    const ambientPerforming = findAmbient(nodeName);
    const targetAmbient = findAmbient(targetName);

    if (!ambientPerforming || !targetAmbient) {
        showEnhancedNotification('Operation Failed', `Could not perform ${operation}: ambient(s) not found.`, 'error');
        return;
    }

    let success = false;
    let blocked = false;
    let blockedReason = '';

    // Direct check before calling applyOperation to mark as blocked if conditions aren't met
    if (ambientPerforming.isLocked) {
        blocked = true;
        blockedReason = `"${operation}" operation for "${nodeName}" is blocked because it is locked.`;
    } else if (targetAmbient.isLocked && (operation === 'in' || operation === 'open')) { // Only target lock blocks in/open
        blocked = true;
        blockedReason = `"${operation}" operation for "${nodeName}" is blocked because target "${targetName}" is locked.`;
    } else if (!hasCapability(nodeName, targetName, operation)) {
        blocked = true;
        blockedReason = `"${operation}" operation for "${nodeName}" is blocked - missing capability.`;
    }

    if (blocked) {
        // Ensure ambient is marked as blocked and its state updated
        ambientPerforming.isBlocked = true;
        ambientPerforming.lastModified = Date.now();
        ambientPerforming.operation = operation;
        getAllProcesses(ambientPerforming).forEach(p => p.block(`waiting for ${operation} to ${targetName}`));

        blockingOperations.push({
            operation: operation,
            target: nodeName,
            value: targetName
        });
        history.push({
            operation: operation,
            target: nodeName,
            value: targetName,
            index: currentIndex++,
            blocked: true,
            success: false
        });
        undone = [];
        showEnhancedNotification("Operation Blocked", blockedReason, "error");
        showCode(nodeName, operation + "_blocked");
    } else {
        success = applyOperation(operation, nodeName, targetName);

        if (success) {
            history.push({
                operation: operation,
                target: nodeName,
                value: targetName,
                index: currentIndex++,
                blocked: false,
                success: true
            });
            undone = [];
            showEnhancedNotification('Operation Executed', `Performed ${operation} operation on "${nodeName}" with target "${targetName}"`, 'success');
            showCode(nodeName, operation);
        } else {
            // This case should ideally be rare if blocking logic above is comprehensive
            // It means applyOperation itself returned false for an unblocked case.
            showEnhancedNotification('Operation Failed', `Could not perform ${operation} operation on "${nodeName}" with target "${targetName}"`, 'error');
            // Ensure it's marked as blocked if applyOperation failed internally for other reasons
            ambientPerforming.isBlocked = true;
            ambientPerforming.lastModified = Date.now();
            ambientPerforming.operation = operation;
            getAllProcesses(ambientPerforming).forEach(p => p.block(`operation failed internally for ${operation}`));
        }
    }

    visualize();
    updateHistory();
    updateThreadVisualization();
}


// Function to create particle effects on node clicks
function createParticles(x, y) {
    const container = document.createElement('div');
    container.className = 'particle-container';
    container.style.left = `${x}px`;
    container.style.top = `${y}px`;
    document.body.appendChild(container);

    const numParticles = 15;
    const colors = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444'];

    for (let i = 0; i < numParticles; i++) {
        const particle = document.createElement('div');
        particle.className = 'particle';

        const size = Math.random() * 8 + 3;
        const angle = Math.random() * Math.PI * 2;
        const distance = Math.random() * 80 + 20;
        const duration = Math.random() * 0.5 + 0.5;
        const color = colors[Math.floor(Math.random() * colors.length)];

        particle.style.width = `${size}px`;
        particle.style.height = `${size}px`;
        particle.style.background = color;
        particle.style.setProperty('--x', Math.cos(angle) * distance);
        particle.style.setProperty('--y', Math.sin(angle) * distance);
        particle.style.animationDuration = `${duration}s`;

        container.appendChild(particle);
    }

    setTimeout(() => {
        container.remove();
    }, 1000);
}

// Listen for clicks on graph to trigger particle effect
document.addEventListener('click', function(e) {
  if (e.target.closest('.node circle')) {
    createParticles(e.pageX, e.pageY);
  }
});

/**
 * Show and populate the node detail modal
 * @param {Object} d - Node data (D3 hierarchy node)
 */
function showNodeDetailModal(d) {
  const modal = document.getElementById("nodeDetailModal");
  const infoBox = document.getElementById("nodeDetailInfoBox");
  const codeBox = document.getElementById("nodeDetailCodeBox");

  // Show modal
  modal.classList.add("show");

  // Get the actual ambient object for more detailed information
  const ambientInstance = findAmbient(d.data.name);

  // Get all processes associated with this ambient
  // Use filter to ensure we get processes directly attached to THIS ambient and its immediate children
  const processes = getAllProcesses(ambientInstance, []).filter(p => p.ambient.name === ambientInstance.name || (p.ambient.parent && p.ambient.parent.name === ambientInstance.name));


  // Populate info box with enhanced information
  let infoContent = `
    <div class="text-2xl font-semibold text-gray-900 mb-4">Ambient: ${d.data.name}</div>

    <div class="mb-4">
      <div class="font-medium text-lg text-blue-600 mb-2">Structure Information</div>
      <ul class="text-sm space-y-2 pl-4">
        <li><span class="font-medium">Parent:</span> ${d.parent ? d.parent.data.name : 'None (Root)'}</li>
        <li><span class="font-medium">Children:</span> ${d.children && d.children.length > 0 ?
          d.children.map(c => `<span class="px-2 py-1 bg-blue-100 text-blue-800 rounded">${c.data.name}</span>`).join(" ") :
          '<span class="text-gray-500">None</span>'}</li>
        <li><span class="font-medium">Path:</span> <span class="text-gray-600">${getAmbientPath(d)}</span></li>
        ${ambientInstance.type ? `<li><span class="font-medium">Type:</span> <span class="px-2 py-1 bg-indigo-100 text-indigo-800 rounded">${ambientInstance.type}</span></li>` : ''}
      </ul>
    </div>

    <div class="mb-4">
      <div class="font-medium text-lg text-green-600 mb-2">State Information</div>
      <ul class="text-sm space-y-2 pl-4">
        <li><span class="font-medium">Last Operation:</span> ${ambientInstance.operation ?
          `<span class="px-2 py-1 rounded" style="background-color:${operationColors[ambientInstance.operation] || '#9ca3af'}20; color:${operationColors[ambientInstance.operation] || '#4b5563'};">${ambientInstance.operation}</span>` :
          '<span class="text-gray-500">None</span>'}</li>
        <li><span class="font-medium">Locked:</span> ${ambientInstance.isLocked ?
          '<span class="px-2 py-1 bg-red-100 text-red-800 rounded">Yes</span>' :
          '<span class="px-2 py-1 bg-green-100 text-green-800 rounded">No</span>'}</li>
        <li><span class="font-medium">Blocked:</span> ${ambientInstance.isBlocked ?
          `<span class="px-2 py-1 bg-yellow-100 text-yellow-800 rounded">Yes (${ambientInstance.operation})</span>` :
          '<span class="px-2 py-1 bg-green-100 text-green-800 rounded">No</span>'}</li>
        ${ambientInstance instanceof DisconnectedMachineAmbient && ambientInstance.isDisconnected !== undefined ? `<li><span class="font-medium">Disconnected:</span> ${ambientInstance.isDisconnected ?
          '<span class="px-2 py-1 bg-purple-100 text-purple-800 rounded">Yes</span>' :
          '<span class="px-2 py-1 bg-gray-100 text-gray-800 rounded">No</span>'}</li>` : ''}
        <li><span class="font-medium">Created At:</span> ${ambientInstance.createdAt ?
          new Date(ambientInstance.createdAt).toLocaleString() :
          '<span class="text-gray-500">Unknown</span>'}</li>
        <li><span class="font-medium">Last Modified:</span> ${ambientInstance.lastModified ?
          new Date(ambientInstance.lastModified).toLocaleString() :
          '<span class="text-gray-500">Unknown</span>'}</li>
      </ul>
    </div>
  `;

  // --- Agent-specific details (New Section) ---
  if (ambientInstance.type && ambientInstance.type !== "Ambient" && ambientInstance.type !== "Host") {
    infoContent += `
      <div class="mb-4">
        <div class="font-medium text-lg text-orange-600 mb-2">${ambientInstance.type} Agent Details</div>
        <ul class="text-sm space-y-2 pl-4">
    `;
    switch (ambientInstance.type) {
      case "Autonomous": // [cite: 125, 158, 236]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Navigates autonomously along a pre-programmed itinerary.</li>
          <li><span class="font-medium">Itinerary:</span> ${ambientInstance.itinerary.length > 0 ? ambientInstance.itinerary.join(' → ') : '<span class="text-gray-500">None defined</span>'}</li>
          <li><span class="font-medium">Current Step:</span> ${ambientInstance.currentItineraryIndex < ambientInstance.itinerary.length ? `Moving to ${ambientInstance.itinerary[ambientInstance.currentItineraryIndex]}` : 'Itinerary completed'}</li>
          <li><span class="font-medium">Interaction:</span> Outward interactions with hosts (simulated via 'comm' and 'miner' ambients).</li>
        `;
        break;
      case "Messenger": // [cite: 125, 159, 257]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Its itinerary can be updated by hosts, and hosts can interact with its content.</li>
          <li><span class="font-medium">Probing:</span> Accepts 'probe' ambients from hosts for controlled access to its internal components.</li>
          <li><span class="font-medium">Forwarding:</span> Can receive new itinerary instructions from hosts via 'dest' ambients.</li>
          <li><span class="font-medium">Current Itinerary:</span> ${ambientInstance.currentItinerary.length > 0 ? ambientInstance.currentItinerary.join(' → ') : '<span class="text-gray-500">No forwarding instructions received yet</span>'}</li>
        `;
        break;
      case "Controlled": // [cite: 125, 160, 275]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Its movement can be controlled and recalled by its originator.</li>
          <li><span class="font-medium">Recall Status:</span> ${ambientInstance.isRecalled ? '<span class="px-2 py-1 bg-red-100 text-red-800 rounded">Being Recalled</span>' : 'Waiting for recall signal'}</li>
          <li><span class="font-medium">Mechanism:</span> Reacts to a 'capsule' ambient sent by a 'ControlAgent' from the originator.</li>
        `;
        break;
      case "Greedy": // [cite: 125, 160, 290]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Dynamically decides its itinerary based on its host environment.</li>
          <li><span class="font-medium">Host Load:</span> ${ambientInstance.parent && ambientInstance.parent.load ? ambientInstance.parent.load.charAt(0).toUpperCase() + ambientInstance.parent.load.slice(1) : '<span class="text-gray-500">Not available</span>'}</li>
          <li><span class="font-medium">Behavior:</span> Attempts to move to less-loaded hosts if its current host load is 'high'.</li>
        `;
        break;
      case "Monitored": // [cite: 125, 164, 297]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Periodically sends signals to its originator; if signals cease, a 'Phoenix' clone is launched.</li>
          <li><span class="font-medium">Originator:</span> ${ambientInstance.originatorName || '<span class="text-gray-500">N/A</span>'}</li>
          <li><span class="font-medium">Signaling:</span> Sends 'signal' ambients every ${ambientInstance.signalInterval / 1000} seconds.</li>
          <li><span class="font-medium">Monitoring:</span> An originator's 'Phoenix Monitor Process' tracks these signals.</li>
        `;
        break;
      case "Disconnected Machine": // [cite: 125, 165, 309]
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Models a machine that can disconnect from the network while retaining live agents.</li>
          <li><span class="font-medium">Original Name:</span> ${ambientInstance.originalName}</li>
          <li><span class="font-medium">Connection:</span> ${ambientInstance.isDisconnected ? '<span class="px-2 py-1 bg-purple-100 text-purple-800 rounded">Disconnected</span> (name changed to secret value)' : '<span class="px-2 py-1 bg-gray-100 text-gray-800 rounded">Connected</span> (original name restored)'}</li>
          <li><span class="font-medium">Agent Behavior:</span> Internal agents remain live but cannot cross the boundary when disconnected.</li>
        `;
        break;
        case "ControlAgent": // ControlAgent is a helper ambient for ControlledAgent abstraction
        infoContent += `
          <li><span class="font-medium">Purpose:</span> Orchestrates the recall of a specific Controlled Agent.</li>
          <li><span class="font-medium">Target Agent:</span> ${ambientInstance.targetAgentName || '<span class="text-gray-500">N/A</span>'}</li>
          <li><span class="font-medium">Originator Home:</span> ${ambientInstance.originatorHomeName || '<span class="text-gray-500">N/A</span>'}</li>
          <li><span class="font-medium">Phase:</span> ${ambientInstance.phase.charAt(0).toUpperCase() + ambientInstance.phase.slice(1)} (Navigating → Encapsulating → Returning)</li>
          <li><span class="font-medium">Mechanism:</span> Navigates to target, creates 'capsule' ambient, and moves target+capsule home.</li>
        `;
        break;
    }
    infoContent += `</ul></div>`;
  }
  // --- End Agent-specific details ---


  infoContent += `
    <div class="mb-4">
      <div class="font-medium text-lg text-yellow-600 mb-2">Process Information</div>
      ${processes.length > 0 ? `
        <div class="grid grid-cols-1 gap-2 pl-4">
          ${processes.map(p => `
            <div class="bg-gray-50 p-3 rounded border border-gray-200">
              <div class="flex justify-between items-center">
                <span class="font-medium">${p.type ? `${p.type}: ` : ''}${p.name}</span>
                <span class="text-xs px-2 py-1 rounded ${
                  p.state === 'running' ? 'bg-green-100 text-green-800' :
                  p.state === 'blocked' ? 'bg-red-100 text-red-800' :
                  p.state === 'completed' ? 'bg-blue-100 text-blue-800' :
                  'bg-yellow-100 text-yellow-800'
                }">${p.state}</span>
              </div>
            </div>
          `).join('')}
        </div>
      ` : '<p class="text-gray-500 italic pl-4">No active processes</p>'}
    </div>

    <div class="mt-4">
      <div class="font-medium text-lg text-purple-600 mb-2">Ambient Calculus Notation</div>
      <div class="bg-gray-50 p-3 rounded border border-gray-200 font-mono text-sm overflow-auto max-h-40">
        ${getSubtreeNotation(d.data.name)}
      </div>
    </div>
  `;
  infoBox.innerHTML = infoContent;

  // Populate code box
  // Use the ambient's actual blocked status to decide code view
  const currentOperationStatus = ambientInstance.isBlocked ? `${ambientInstance.operation}_blocked` : ambientInstance.operation;
  showCode(d.data.name, currentOperationStatus || ambientInstance.type || "default"); // Default to agent type if no operation
  if (ambientInstance.type && ambientInstance.type !== "Ambient" && ambientInstance.type !== "Host") {
      // For agents, always show their specific C# abstraction code unless an operation is blocked
      showCode(d.data.name, currentOperationStatus || ambientInstance.type);
  } else {
      showCode(d.data.name, currentOperationStatus || "default");
  }


  // Render subtree graph
  renderSubtreeGraph(d);
}

/**
 * Helper function to get ambient path
 * @param {Object} d - D3 hierarchy node
 * @returns {string} Path string
 */
function getAmbientPath(d) {
  const path = [];
  let current = d;

  while (current) {
    path.unshift(current.data.name);
    current = current.parent;
  }

  return path.join(' / ');
}

/**
 * Helper function to get ambient subtree notation
 * @param {string} name - Ambient name
 * @returns {string} Notation string
 */
function getSubtreeNotation(name) {
  const ambient = findAmbient(name);
  if (!ambient) return 'Not found';

  return ambient.toString();
}

/**
 * Hide the node detail modal
 */
function hideNodeDetailModal() {
  const modal = document.getElementById("nodeDetailModal");
  modal.classList.remove("show");

  // Clear the graph
  const graphContainer = document.getElementById("nodeDetailGraph");
  graphContainer.innerHTML = "";

  // Restore main visualization (needed if modal showed a different view)
  visualize();
}

/**
 * Render a subtree graph in the node detail modal
 * @param {Object} d - Node data (D3 hierarchy node)
 */
function renderSubtreeGraph(d) {
  const graphContainer = document.getElementById("nodeDetailGraph");
  graphContainer.innerHTML = "";

  const { width, height } = graphContainer.getBoundingClientRect();

  const svg = d3.select("#nodeDetailGraph").append("svg")
    .attr("width", "100%")
    .attr("height", "100%")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("preserveAspectRatio", "xMidYMid meet")
    .style("font-family", "'Inter', sans-serif");

  const g = svg.append("g");

  const zoom = d3.zoom()
    .scaleExtent([0.5, 2])
    .on("zoom", (event) => {
      g.attr("transform", event.transform);
    });

  svg.call(zoom);

  svg.call(zoom.transform, d3.zoomIdentity
    .translate(width / 2, height / 4) // Adjust for modal size
    .scale(0.8));

  // Create a subtree from the selected node's data (copy essential properties)
  // Reconstruct an ambient-like object for d3.hierarchy
  function createSubtreeData(nodeData) {
      const subtree = {
          name: nodeData.name,
          children: [],
          color: nodeData.color,
          operation: nodeData.operation,
          processes: nodeData.processes,
          isLocked: nodeData.isLocked,
          isBlocked: nodeData.isBlocked,
          type: nodeData.type
      };
      if (nodeData.children) {
          subtree.children = nodeData.children.map(child => createSubtreeData(child));
      }
      return subtree;
  }
  const subtreeData = createSubtreeData(d.data); // Use the actual data from the D3 node
  const root = d3.hierarchy(subtreeData);

  const treeWidth = width - 40;
  const treeHeight = height - 40;

  const treeLayout = d3.tree()
    .size([treeWidth, treeHeight])
    .nodeSize([60, 80]); // Adjust node size for modal display

  treeLayout(root);

  const links = g.selectAll(".link")
    .data(root.links())
    .join("path")
    .attr("class", "link")
    .attr("d", d => {
      return `M${d.source.x},${d.source.y}
              C${d.source.x},${(d.source.y + d.target.y) / 2}
               ${d.target.x},${(d.source.y + d.target.y) / 2}
               ${d.target.x},${d.target.y}`;
    })
    .attr("fill", "none")
    .attr("stroke", "#9ca3af")
    .attr("stroke-width", 2)
    .attr("opacity", 0)
    .transition()
    .duration(400) // Faster animation for modal
    .delay((d, i) => i * 30)
    .attr("opacity", 1);

  const nodeGroups = g.selectAll(".node")
    .data(root.descendants())
    .join("g")
    .attr("class", d => `node ${d.data.operationAnimation || ""}`)
    .attr("transform", d => `translate(${d.x},${d.y})`);

  nodeGroups.append("circle")
    .attr("r", 16) // Smaller radius for modal view
    .attr("fill", "rgba(0,0,0,0.2)")
    .attr("transform", "translate(2,2)")
    .attr("opacity", 0)
    .transition()
    .duration(300)
    .delay((d, i) => i * 30)
    .attr("opacity", 0.3);

  nodeGroups.append("circle")
    .attr("r", 0)
    .attr("fill", d => d.data.color || nodeColors[0])
    .attr("stroke", d => d3.color(d.data.color || nodeColors[0]).darker(0.8))
    .attr("stroke-width", 1.5)
    .transition()
    .duration(300)
    .delay((d, i) => i * 30)
    .attr("r", 14);

  // Process badges (smaller for modal)
  nodeGroups.each(function(d) {
    if (d.data.processes && d.data.processes.length > 0) {
      d3.select(this)
        .append("circle")
        .attr("class", "process-badge")
        .attr("cx", 10)
        .attr("cy", -10)
        .attr("r", 6)
        .attr("fill", "#f59e0b")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 1)
        .attr("opacity", 0)
        .transition()
        .duration(200)
        .delay((d, i) => i * 30 + 150)
        .attr("opacity", 1);
    }
  });

  // Lock icons (smaller for modal)
  nodeGroups.each(function(d) {
    if (d.data.isLocked) {
      d3.select(this)
        .append("path")
        .attr("class", "lock-icon")
        .attr("d", lockIconPath)
        .attr("fill", "rgba(0, 0, 0, 0.4)")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 1)
        .attr("transform", "scale(0.6)") // Scale down
        .attr("opacity", 0)
        .transition()
        .duration(200)
        .delay((d, i) => i * 30 + 150)
        .attr("opacity", 1);
    }
  });

  // Blocked icons (smaller for modal)
  nodeGroups.each(function(d) {
    if (d.data.isBlocked) {
      d3.select(this)
        .append("path")
        .attr("class", "blocked-icon")
        .attr("d", blockedIconPath)
        .attr("fill", "#ef4444")
        .attr("transform", "translate(0, -16) scale(0.6)") // Adjust position and scale
        .attr("opacity", 0)
        .transition()
        .duration(200)
        .delay((d, i) => i * 30 + 150)
        .attr("opacity", 0.8);
    }
  });

  nodeGroups.append("text")
    .attr("dy", 4)
    .attr("text-anchor", "middle")
    .text(d => d.data.name)
    .style("font-size", "12px")
    .style("fill", "#fff")
    .style("font-weight", "500")
    .style("opacity", 0)
    .style("pointer-events", "none")
    .style("user-select", "none")
    .style("text-shadow", "0 1px 2px rgba(0,0,0,0.3)")
    .transition()
    .duration(300)
    .delay((d, i) => i * 30 + 100)
    .style("opacity", 1);
}

// Function to show custom context menu
function showContextMenu(event, d) {
  removeContextMenu(); // Remove any existing context menu

  const [x, y] = d3.pointer(event, svg.node()); // Get coordinates relative to SVG

  const nodeName = d.data.name;
  const parentNode = d.parent; // D3 hierarchy parent node
  const ambientInstance = findAmbient(nodeName); // Get actual Ambient object

  const menu = d3.select("#graph").append("div")
    .attr("id", "customContextMenu")
    .style("position", "absolute")
    .style("top", `${y}px`)
    .style("left", `${x + 10}px`) // Offset from mouse pointer
    .style("z-index", "1000")
    .style("background", "var(--context-menu-bg, #1f2937)") // Use CSS variables for theming
    .style("color", "var(--context-menu-text, #fff)")
    .style("padding", "4px 0")
    .style("border-radius", "6px")
    .style("font-size", "12px")
    .style("box-shadow", "0 2px 6px rgba(0,0,0,0.3)")
    .style("min-width", "150px")
    .style("user-select", "none"); // Prevent text selection

  // 1. Information Option
  menu.append("div")
    .text("ℹ️ Information")
    .attr("class", "context-menu-item")
    .on("click", () => {
      showNodeDetailModal(d);
      removeContextMenu();
    });

  // Add separator
  menu.append("div").attr("class", "context-menu-separator");

  // 2. Open Ambient (if applicable)
  // Only allow if it has a parent and the ambient itself is not locked, and has capability.
  // The 'open' operation is called by the parent of the target to open.
  if (parentNode && ambientInstance && nodeName !== "root") {
    const parentAmbient = findAmbient(parentNode.data.name);
    const canOpen = parentAmbient && !parentAmbient.isLocked && !ambientInstance.isLocked && hasCapability(parentAmbient.name, nodeName, "open");

    menu.append("div")
      .text("🔓 Open Ambient")
      .attr("class", "context-menu-item" + (canOpen ? "" : " disabled"))
      .on("click", () => {
        if (!canOpen) {
          showEnhancedNotification("Operation Blocked", `Cannot open "${nodeName}": no capability or locked.`, "error");
          removeContextMenu();
          return;
        }
        executeTargetedOperation("open", parentAmbient.name, nodeName); // Parent opens its child
        removeContextMenu();
      });
  }

  // 3. Lock/Release Ambient
  if (ambientInstance && nodeName !== "root") { // Root cannot be locked/unlocked in this context
      if (ambientInstance.isLocked) {
          menu.append("div")
              .text("🔓 Release Lock")
              .attr("class", "context-menu-item")
              .on("click", () => {
                  applyOperation("release", nodeName, null);
                  showEnhancedNotification("Ambient Unlocked", `Ambient "${nodeName}" is now unlocked.`, "info");
                  visualize();
                  updateHistory();
                  updateThreadVisualization();
                  removeContextMenu();
              });
      } else {
          menu.append("div")
              .text("🔒 Lock Ambient")
              .attr("class", "context-menu-item")
              .on("click", () => {
                  applyOperation("lock", nodeName, null);
                  showEnhancedNotification("Ambient Locked", `Ambient "${nodeName}" is now locked.`, "info");
                  visualize();
                  updateHistory();
                  updateThreadVisualization();
                  removeContextMenu();
              });
      }
  }

  // Add separator if any above options were added
  if ((parentNode && ambientInstance && nodeName !== "root") || (ambientInstance && nodeName !== "root")) {
    menu.append("div").attr("class", "context-menu-separator");
  }

  // 4. Add Ambient / Create Agent Submenu
  const addAmbientMenu = menu.append("div")
      .text("➕ Create New Ambient/Agent")
      .attr("class", "context-menu-item")
      .on("click", () => {
          // Prevent default click behavior as we're opening a sub-menu
          d3.event.stopPropagation();
          // Remove previous submenu if any
          d3.select("#createAgentSubMenu").remove();

          const subMenu = menu.append("div")
              .attr("id", "createAgentSubMenu")
              .style("position", "absolute")
              .style("background", "var(--context-menu-bg, #1f2937)")
              .style("color", "var(--context-menu-text, #fff)")
              .style("border-radius", "6px")
              .style("box-shadow", "0 2px 8px rgba(0,0,0,0.3)")
              .style("padding", "4px 0")
              .style("left", "calc(100% + 5px)") // Position next to parent item
              .style("top", "0px")
              .style("min-width", "180px")
              .style("z-index", "1001");

          const createAgentOption = (typeText, typeValue) => {
              subMenu.append("div")
                  .text(typeText)
                  .attr("class", "context-menu-item")
                  .on("click", () => {
                      const name = prompt(`Enter name for new ${typeText} under "${nodeName}"`);
                      if (!name) { removeContextMenu(); return; }

                      let itinerary = [];
                      let originator = null;

                      if (typeValue === "Autonomous") {
                          const itineraryStr = prompt("Enter itinerary (comma-separated host names, e.g., HostB,HostC):", "");
                          if (itineraryStr) itinerary = itineraryStr.split(',').map(s => s.trim());
                      } else if (typeValue === "Monitored" || typeValue === "Controlled") {
                          originator = prompt("Enter originator ambient name (e.g., root):", "root");
                      }

                      const success = applyCreateOperation(name, nodeName, typeValue, itinerary, originator);
                      if (success) {
                        showEnhancedNotification("Ambient Created", `"${name}" (${typeText}) added under "${nodeName}"`, "success");
                        visualize(); updateHistory(); updateThreadVisualization();
                      }
                      removeContextMenu();
                  });
          };

          createAgentOption("Regular Ambient", "Ambient");
          createAgentOption("Host", "Host");
          subMenu.append("div").attr("class", "context-menu-separator");
          createAgentOption("Autonomous Agent", "Autonomous");
          createAgentOption("Messenger Agent", "Messenger");
          createAgentOption("Controlled Agent", "Controlled");
          createAgentOption("Greedy Agent", "Greedy");
          createAgentOption("Monitored Agent", "Monitored");
          createAgentOption("Disconnected Machine", "Disconnected");

          // Position the sub-menu dynamically to avoid going off-screen
          const subMenuElement = subMenu.node();
          const menuRect = menu.node().getBoundingClientRect();
          const subMenuWidth = subMenuElement.offsetWidth;
          const subMenuHeight = subMenuElement.offsetHeight;

          let subMenuX = menuRect.right + 5;
          let subMenuY = menuRect.top;

          if (subMenuX + subMenuWidth > window.innerWidth) {
              subMenuX = menuRect.left - subMenuWidth - 5;
          }
          if (subMenuY + subMenuHeight > window.innerHeight) {
              subMenuY = window.innerHeight - subMenuHeight - 10;
          }
          subMenu.style("left", `${subMenuX - d3.select("#graph").node().getBoundingClientRect().left}px`);
          subMenu.style("top", `${subMenuY - d3.select("#graph").node().getBoundingClientRect().top}px`);
      });


  // 5. Add Process
  menu.append("div")
    .text("🧬 Add Process")
    .attr("class", "context-menu-item")
    .on("click", () => {
      const processName = prompt(`Enter process name to add to "${nodeName}"`);
      if (!processName) { removeContextMenu(); return; }
      const ambientInstance = findAmbient(nodeName); // Get the actual Ambient instance
      if (ambientInstance) {
        const newProcess = new Process(processName, ambientInstance); // Create Process instance
        ambientInstance.addProcess(newProcess); // Add to ambient's processes
        showEnhancedNotification("Process Added", `Process "${processName}" added to "${nodeName}"`, "success");
        visualize();
        updateThreadVisualization(); // Update threads panel
        updateHistory();
      }
      removeContextMenu();
    });

  // Add separator
  menu.append("div").attr("class", "context-menu-separator");

  // 6. Agent-specific actions (e.g., Disconnect/Reconnect for DisconnectedMachineAmbient)
  if (ambientInstance instanceof DisconnectedMachineAmbient) {
      if (ambientInstance.isDisconnected) {
          menu.append("div")
              .text("🔗 Reconnect Machine")
              .attr("class", "context-menu-item")
              .on("click", () => {
                  applyOperation("reconnect", nodeName, null);
                  removeContextMenu();
              });
      } else {
          menu.append("div")
              .text("🔌 Disconnect Machine")
              .attr("class", "context-menu-item")
              .on("click", () => {
                  applyOperation("disconnect", nodeName, null);
                  removeContextMenu();
              });
      }
  }

  // Recall Controlled Agent (usually from an Originator Ambient - e.g., 'root')
  // This would typically be a capability of the 'root' or a specific 'Originator' ambient
  if (nodeName === "root" || ambientInstance.type === "Host") { // Assuming 'root' or any 'Host' can initiate recall
      const controlledAgents = getAllProcesses().filter(p => p.ambient.type === "Controlled" && p.ambient.isRecalled === false); // Only show not-yet-recalled agents
      if (controlledAgents.length > 0) {
          if (!(ambientInstance instanceof DisconnectedMachineAmbient && ambientInstance.isDisconnected)) { // Cannot recall if the host itself is disconnected
              if (menu.select(".context-menu-separator").empty()) menu.append("div").attr("class", "context-menu-separator"); // Add separator if not present
              const recallSubMenu = menu.append("div")
                  .text("↩️ Recall Controlled Agent")
                  .attr("class", "context-menu-item")
                  .on("click", () => {
                      d3.event.stopPropagation();
                      d3.select("#recallAgentSubMenu").remove(); // Remove previous submenu

                      const subMenu = menu.append("div")
                          .attr("id", "recallAgentSubMenu")
                          .style("position", "absolute")
                          .style("background", "var(--context-menu-bg, #1f2937)")
                          .style("color", "var(--context-menu-text, #fff)")
                          .style("border-radius", "6px")
                          .style("box-shadow", "0 2px 8px rgba(0,0,0,0.3)")
                          .style("padding", "4px 0")
                          .style("left", "calc(100% + 5px)")
                          .style("top", "0px")
                          .style("min-width", "180px")
                          .style("z-index", "1001");

                      controlledAgents.forEach(p => {
                          subMenu.append("div")
                              .text(`Recall ${p.ambient.name}`)
                              .attr("class", "context-menu-item")
                              .on("click", () => {
                                  // The 'recall' operation targets the ControlledAgent, but the 'value' is the originator's home (nodeName)
                                  applyOperation("recall", p.ambient.name, nodeName);
                                  removeContextMenu();
                              });
                      });

                      // Position the sub-menu dynamically
                      const subMenuElement = subMenu.node();
                      const itemRect = d3.event.target.getBoundingClientRect(); // Get rect of the clicked menu item
                      const subMenuWidth = subMenuElement.offsetWidth;
                      const subMenuHeight = subMenuElement.offsetHeight;

                      let subMenuX = itemRect.right + 5;
                      let subMenuY = itemRect.top;

                      if (subMenuX + subMenuWidth > window.innerWidth) {
                          subMenuX = itemRect.left - subMenuWidth - 5;
                      }
                      if (subMenuY + subMenuHeight > window.innerHeight) {
                          subMenuY = window.innerHeight - subMenuHeight - 10;
                      }
                      subMenu.style("left", `${subMenuX - d3.select("#graph").node().getBoundingClientRect().left}px`);
                      subMenu.style("top", `${subMenuY - d3.select("#graph").node().getBoundingClientRect().top}px`);
                  });
          }
      }
  }


  // Messenger Agent - Inject Forwarding Instructions
  if (ambientInstance instanceof MessengerAgentAmbient) {
    if (menu.select(".context-menu-separator").empty()) menu.append("div").attr("class", "context-menu-separator");
    menu.append("div")
        .text("➡️ Inject Forwarding (Dest) Ambient")
        .attr("class", "context-menu-item")
        .on("click", () => {
            const itineraryStr = prompt(`Enter itinerary for ${nodeName} (comma-separated host names, e.g., HostB,HostC):`, "");
            if (itineraryStr) {
                const destAmbientName = `dest_${itineraryStr.replace(/,/g, '_')}`; // Create a dest ambient name reflecting itinerary
                const destAmbient = new Ambient(destAmbientName, ambientInstance); // Create it directly as a child of the messenger
                showEnhancedNotification("Forwarding Instruction", `Injected forwarding instruction into ${nodeName}.`, "info");
                visualize(); updateHistory(); updateThreadVisualization();
            }
            removeContextMenu();
        });
  }

  // Host specific: Toggle Host Load (for Greedy Agent demo)
  if (ambientInstance.type === "Host") {
    if (menu.select(".context-menu-separator").empty()) menu.append("div").attr("class", "context-menu-separator");
    menu.append("div")
        .text("📊 Toggle Host Load")
        .attr("class", "context-menu-item")
        .on("click", () => {
            ambientInstance.load = (ambientInstance.load === 'high' ? 'low' : 'high');
            showEnhancedNotification("Host Load Changed", `Host ${nodeName} load set to ${ambientInstance.load.toUpperCase()}.`, "info");
            visualize(); // Re-render to update any Greedy Agents reacting to this
            updateThreadVisualization();
            removeContextMenu();
        });
  }

  // Monitored Agent specific: Simulate Signal Failure
  if (ambientInstance instanceof MonitoredAgentAmbient) {
    if (menu.select(".context-menu-separator").empty()) menu.append("div").attr("class", "context-menu-separator");
    menu.append("div")
        .text("⚠️ Simulate Signal Failure")
        .attr("class", "context-menu-item")
        .on("click", () => {
            const cabinmanProc = ambientInstance.processes.find(p => p.name.startsWith('cabinman_'));
            if (cabinmanProc && cabinmanProc.intervalId) {
                clearInterval(cabinmanProc.intervalId); // Stop sending signals
                cabinmanProc.state = 'blocked'; // Indicate it's no longer running its routine
                showEnhancedNotification("Signal Failure", `Simulating signal failure from ${nodeName}. Phoenix launch expected.`, "warning");
                visualize();
                updateThreadVisualization();
            } else {
                showEnhancedNotification("Error", `${nodeName} is not actively signaling or cabinman process not found.`, "error");
            }
            removeContextMenu();
        });
  }


  // Position the context menu
  const menuElement = menu.node();
  const menuWidth = menuElement.offsetWidth;
  const menuHeight = menuElement.offsetHeight;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let finalX = x + 10;
  let finalY = y;

  if (finalX + menuWidth > viewportWidth) {
      finalX = x - menuWidth - 10; // Try to open to the left
  }
  if (finalY + menuHeight > viewportHeight) {
      finalY = viewportHeight - menuHeight - 10; // Try to open upwards
  }
  menu.style("left", `${finalX}px`)
      .style("top", `${finalY}px`);

  // Auto-hide context menu on outside click
  setTimeout(() => {
    document.addEventListener("click", removeContextMenu, { once: true });
  }, 10);
}

// Function to remove custom context menu
function removeContextMenu() {
  const menu = document.getElementById("customContextMenu");
  if (menu) menu.remove();
  // Ensure any sub-menus are also removed
  d3.select("#createAgentSubMenu").remove();
  d3.select("#recallAgentSubMenu").remove();
}

// Prevent the default right-click menu in the graph area
document.getElementById("graph")?.addEventListener("contextmenu", function(e) {
  e.preventDefault();
});