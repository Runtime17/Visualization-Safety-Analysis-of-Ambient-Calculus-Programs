/**
 * enhanced-operations.js - Enhanced node interactions for the Ambient Calculus Simulator
 * This code implements improved drag-and-drop and removes explicit ARC references for operations
 */

/**
 * Handle node click to perform open operation.
 * Now primarily used by context menu or programmatically, but kept for direct usage if needed.
 * @param {Event} event - Mouse event
 * @param {Object} d - Node data
 */
function handleNodeClick(event, d) {
    // Prevent click from triggering if we just finished a drag operation
    if (event.defaultPrevented || d.data.name === "root") return;

    // Direct click no longer performs 'open' by default, use context menu or modal
    // This function can be repurposed or removed depending on desired UX for direct clicks.
    showNodeDetailModal(d); // Default click behavior to open details
}


/**
 * Enhanced drag ended handler for ambient operations (in/out)
 * This is the primary entry point for drag-based movement operations.
 * @param {Event} event - Drag event
 * @param {Object} d - Node data
 */
function enhancedDragEnded(event, d) {
    d3.select(this).classed("dragging", false);

    d3.select(this).selectAll(".drag-trail").remove(); // Remove drag trail

    d3.select(this).select("circle")
        .transition()
        .duration(200)
        .attr("r", 24) // Revert size
        .attr("fill", d => d.data.color || nodeColors[0]);

    const draggedNodeName = d.data.name;
    const draggedAmbient = findAmbient(draggedNodeName);
    if (!draggedAmbient) {
        visualize(); // Reset visualization if ambient somehow missing
        return;
    }

    // Determine drop target: closest node or outside current parent
    const mouseX = event.x,
        mouseY = event.y;

    const nodes = d3.selectAll(".node").nodes();
    let closestNode = null;
    let minDistance = Infinity;
    let isParentNodeDrop = false;

    for (const nodeElement of nodes) {
        const nodeData = d3.select(nodeElement).datum();
        const nodeName = nodeData.data.name;

        if (nodeName === draggedNodeName) continue; // Cannot drop on self

        const transform = d3.select(nodeElement).attr("transform");
        const translate = transform.match(/translate\(([^,]+),([^)]+)\)/);
        if (!translate) continue;

        const nodeX = parseFloat(translate[1]);
        const nodeY = parseFloat(translate[2]);

        const distance = Math.sqrt(Math.pow(mouseX - nodeX, 2) + Math.pow(mouseY - nodeY, 2));

        // If dropped near a node
        if (distance < 40) { // Threshold for considering a drop on a node
            // Check if it's the parent node for an 'out' operation
            if (draggedAmbient.parent && nodeName === draggedAmbient.parent.name) {
                closestNode = nodeName;
                isParentNodeDrop = true;
                break; // Prioritize dropping on parent for 'out'
            }
            // Otherwise, consider as a potential 'in' target (sibling)
            if (distance < minDistance) {
                minDistance = distance;
                closestNode = nodeName;
                isParentNodeDrop = false;
            }
        }
    }

    if (closestNode) {
        if (isParentNodeDrop) {
            // Attempt 'out' operation (dropping on parent)
            handleOutOperation(draggedNodeName, closestNode, event.x, event.y);
        } else {
            // Attempt 'in' operation (dropping on a sibling)
            handleInOperation(draggedNodeName, closestNode, event.x, event.y);
        }
    } else {
        // No specific target node detected, reset visualization
        visualize();
    }
}


/**
 * Handle 'in' operation when a node is dropped on a sibling
 * @param {string} draggedNodeName - Name of the ambient being moved
 * @param {string} targetNodeName - Name of the target ambient (sibling)
 * @param {number} x - X coordinate of drop point for effect
 * @param {number} y - Y coordinate of drop point for effect
 */
function handleInOperation(draggedNodeName, targetNodeName, x, y) {
    const draggedAmbient = findAmbient(draggedNodeName);
    const targetAmbient = findAmbient(targetNodeName);

    if (!draggedAmbient || !targetAmbient) {
        showEnhancedNotification("Operation Failed", `Ambient(s) not found for 'in' operation.`, "error");
        return;
    }

    let success = false;
    let blocked = false;

    if (draggedAmbient.isLocked || targetAmbient.isLocked) { // Check locks first
        blocked = true;
    } else {
        // Check capability
        if (!hasCapability(draggedNodeName, targetNodeName, "in")) {
            blocked = true;
        } else {
            success = draggedAmbient.in(targetNodeName);
        }
    }

    if (blocked) {
        createWarningEffect(x, y);
        blockingOperations.push({
            operation: "in",
            target: draggedNodeName,
            value: targetNodeName
        });
        draggedAmbient.isBlocked = true; // Mark as blocked
        draggedAmbient.lastModified = Date.now();
        draggedAmbient.operation = "in"; // Store attempted operation
        getAllProcesses(draggedAmbient).forEach(p => p.block(`waiting for 'in' to ${targetNodeName}`));

        history.push({
            operation: "in",
            target: draggedNodeName,
            value: targetNodeName,
            index: currentIndex++,
            blocked: true,
            success: false
        });
        undone = [];
        showEnhancedNotification("Operation Blocked",
            `"in" operation for "${draggedNodeName}" is blocked - waiting for capability or unlocked state`,
            "error");
        showCode(draggedNodeName, "in_blocked");
    } else if (success) {
        createSuccessEffect(x, y);
        history.push({
            operation: "in",
            target: draggedNodeName,
            value: targetNodeName,
            index: currentIndex++,
            blocked: false,
            success: true
        });
        undone = [];
        showEnhancedNotification("Node Moved", `Node "${draggedNodeName}" moved into "${targetNodeName}"`, "success");
        showCode(draggedNodeName, "in");
    } else {
        showEnhancedNotification("Operation Failed", `Could not move "${draggedNodeName}" into "${targetNodeName}"`, "error");
    }

    visualize();
    updateHistory();
    updateThreadVisualization();
}

/**
 * Handle 'out' operation when a node is dropped on its parent
 * @param {string} draggedNodeName - Name of the ambient being moved
 * @param {string} parentNodeName - Name of the parent ambient (target of the 'out' op)
 * @param {number} x - X coordinate of drop point for effect
 * @param {number} y - Y coordinate of drop point for effect
 */
function handleOutOperation(draggedNodeName, parentNodeName, x, y) {
    const draggedAmbient = findAmbient(draggedNodeName);

    if (!draggedAmbient || !draggedAmbient.parent) {
        showEnhancedNotification("Operation Failed", `Ambient "${draggedNodeName}" has no valid parent for 'out' operation.`, "error");
        return;
    }

    let success = false;
    let blocked = false;

    if (draggedAmbient.isLocked) { // Check locks first
        blocked = true;
    } else {
        // Check capability: current parent must match 'parentNodeName' for 'out' and caller must not be locked
        if (!hasCapability(draggedNodeName, draggedAmbient.parent.name, "out")) {
            blocked = true;
        } else {
            success = draggedAmbient.out(draggedAmbient.parent.name); // Pass actual parent name for operation
        }
    }

    if (blocked) {
        createWarningEffect(x, y);
        blockingOperations.push({
            operation: "out",
            target: draggedNodeName,
            value: parentNodeName
        });
        draggedAmbient.isBlocked = true; // Mark as blocked
        draggedAmbient.lastModified = Date.now();
        draggedAmbient.operation = "out";
        getAllProcesses(draggedAmbient).forEach(p => p.block(`waiting for 'out' of ${parentNodeName}`));

        history.push({
            operation: "out",
            target: draggedNodeName,
            value: parentNodeName,
            index: currentIndex++,
            blocked: true,
            success: false
        });
        undone = [];
        showEnhancedNotification("Operation Blocked",
            `"out" operation for "${draggedNodeName}" is blocked - waiting for capability or unlocked state`,
            "error");
        showCode(draggedNodeName, "out_blocked");
    } else if (success) {
        createSuccessEffect(x, y);
        history.push({
            operation: "out",
            target: draggedNodeName,
            value: parentNodeName, // Log the parent it moved out of
            index: currentIndex++,
            blocked: false,
            success: true
        });
        undone = [];
        showEnhancedNotification("Node Moved Out",
            `Node "${draggedNodeName}" moved out of "${parentNodeName}"`,
            "success");
        showCode(draggedNodeName, "out");
    } else {
        showEnhancedNotification("Operation Failed", `Could not move "${draggedNodeName}" out of "${parentNodeName}"`, "error");
    }

    visualize();
    updateHistory();
    updateThreadVisualization();
}

// Ensure the drag behavior is applied to nodes when visualization updates
document.addEventListener("DOMContentLoaded", function() {
  // Re-apply drag behavior after visualization renders
  // This might be better handled by a callback in visualize function itself
  // or by ensuring D3's .join handles it for new/updated nodes
  setTimeout(() => {
    d3.selectAll(".node")
      .call(d3.drag()
        .on("start", dragStarted)
        .on("drag", dragging)
        .on("end", enhancedDragEnded)
      );
  }, 500); // Small delay to ensure elements are in DOM
});