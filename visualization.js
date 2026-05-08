/**
 * visualization.js - Handles D3.js graph visualization of the ambient tree
 */

// D3 visualization variables
let svg;
let simulation; // Not directly used with d3.tree, but kept for consistency
let zoomBehavior;
let flowParticles = [];
let flowAnimationFrame;

/**
 * Main visualization function that renders the ambient tree graph
 */
function visualize() {
  const graphContainer = document.getElementById("graph");
  const { width, height } = graphContainer.getBoundingClientRect();

  graphContainer.innerHTML = ""; // Clear existing SVG

  svg = d3.select("#graph").append("svg")
    .attr("width", "100%")
    .attr("height", "100%")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("preserveAspectRatio", "xMidYMid meet")
    .style("font-family", "'Inter', sans-serif");

  const g = svg.append("g");

  zoomBehavior = d3.zoom()
    .scaleExtent([0.2, 3])
    .on("zoom", (event) => {
      g.attr("transform", event.transform);
    });

  svg.call(zoomBehavior);

  const initialScale = width < 800 ? 0.8 : 1;
  svg.call(zoomBehavior.transform, d3.zoomIdentity
    .translate(width / 2, height / 6) // Center x, slight offset y for tree layout
    .scale(initialScale));

  const root = d3.hierarchy(ambientTree); // D3.js hierarchy from our Ambient class structure
  const treeWidth = width < 800 ? width - 60 : width - 100;
  const treeHeight = height < 600 ? height - 40 : height - 80;

  const treeLayout = d3.tree()
    .size([treeWidth, treeHeight]) // Size of the tree layout
    .nodeSize([65, 85]); // Fixed size for nodes for better spacing

  treeLayout(root); // Apply the tree layout to the hierarchy

  // Draw links between nodes
  const links = g.selectAll(".link")
    .data(root.links())
    .join("path")
    .attr("class", "link")
    .attr("d", d => {
      // Create a curved path for better visual flow
      return `M${d.source.x},${d.source.y}
              C${d.source.x},${(d.source.y + d.target.y) / 2}
               ${d.target.x},${(d.source.y + d.target.y) / 2}
               ${d.target.x},${d.target.y}`;
    })
    .attr("fill", "none")
    .attr("stroke", "#9ca3af")
    .attr("stroke-width", 2)
    .attr("opacity", 0) // Start invisible for animation
    .transition()
    .duration(800)
    .delay((d, i) => i * 50)
    .attr("opacity", 1);

  // Store link paths for flow particles
  const linkPaths = [];
  links.each(function(d) {
    linkPaths.push({
      path: this,
      source: { x: d.source.x, y: d.source.y },
      target: { x: d.target.x, y: d.target.y }
    });
  });

  // Create node groups
  const nodeGroups = g.selectAll(".node")
    .data(root.descendants())
    .join("g")
    .attr("class", d => `node ${d.data.operationAnimation || ""}`)
    .attr("transform", d => `translate(${d.x},${d.y})`)
    .attr("data-name", d => d.data.name)
    .attr("data-operation", d => d.data.operation || "")
    .attr("data-processes", d => (d.data.processes && d.data.processes.length) || 0)
    .style("cursor", "grab")
    .call(d3.drag()
      .on("start", dragStarted)
      .on("drag", dragging)
      .on("end", enhancedDragEnded) // Use the enhanced drag handler
    );


  // Add shadow effect for nodes
  nodeGroups.append("circle")
    .attr("r", isMobileOrSmallScreen() ? 20 : 26)
    .attr("fill", "rgba(0,0,0,0.2)")
    .attr("transform", "translate(3,3)") // Offset for shadow
    .attr("opacity", 0)
    .transition()
    .duration(600)
    .delay((d, i) => i * 50)
    .attr("opacity", 0.3);

  // Add main circle for nodes
  nodeGroups.append("circle")
    .attr("r", 0) // Start with radius 0 for animation
    .attr("fill", d => d.data.color || nodeColors[0])
    .attr("stroke", d => d3.color(d.data.color || nodeColors[0]).darker(0.8))
    .attr("stroke-width", 2)
    .on("mouseover", function(event, d) {
      d3.select(this)
        .transition()
        .duration(100)
        .attr("r", isMobileOrSmallScreen() ? 22 : 28) // Slightly larger on hover
        .attr("fill", d => d3.color(d.data.color || nodeColors[0]).brighter(0.3));

      highlightConnections(d); // Highlight related links/nodes

      // Show process tooltip if processes exist
      if (d.data.processes && d.data.processes.length > 0) {
        showProcessTooltip(event, d);
      }
    })
    .on("mouseout", function(event, d) {
      d3.select(this)
        .transition()
        .duration(100)
        .attr("r", isMobileOrSmallScreen() ? 18 : 24) // Revert size on mouse out
        .attr("fill", d => d.data.color || nodeColors[0]);

      resetHighlights(); // Reset link/node highlights

      hideTooltip(); // Hide any active tooltips
    })
    .on("click", function(event, d) {
      // Prevent click from triggering if we just finished a drag operation
      if (event.defaultPrevented) return;
      showNodeDetailModal(d); // Show node details on click
    })
    .on("contextmenu", (event, d) => {
      event.preventDefault(); // Prevent default browser context menu
      showContextMenu(event, d); // Show custom context menu
    })
    .transition()
    .duration(600)
    .delay((d, i) => i * 50)
    .attr("r", isMobileOrSmallScreen() ? 18 : 24) // Final radius after animation
    .on("end", function(d) {
      const now = Date.now();
      const isRecent = (d.data.lastModified && now - d.data.lastModified < 3000); // Check for recent modification
      // Apply glow effect for recently modified nodes
      if (isRecent) {
        d3.select(this)
          .transition()
          .duration(300)
          .attr("filter", "url(#glow)")
          .transition()
          .duration(2000)
          .attr("filter", null); // Remove glow after duration
      }
    });

  // Add glow filter for highlighting
  svg.append("defs").append("filter")
    .attr("id", "glow")
    .append("feGaussianBlur")
    .attr("stdDeviation", "2.5")
    .attr("result", "coloredBlur");

  // Add process badges
  nodeGroups.each(function(d) {
    if (d.data.processes && d.data.processes.length > 0) {
      d3.select(this)
        .append("circle")
        .attr("class", "process-badge")
        .attr("cx", 15)
        .attr("cy", -15)
        .attr("r", 10)
        .attr("fill", "#f59e0b")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 1.5)
        .attr("opacity", 0)
        .transition()
        .duration(400)
        .delay((d, i) => i * 50 + 300)
        .attr("opacity", 1)
        .attrTween("r", function() {
          return function(t) {
            return 8 + Math.sin(t * Math.PI) * 3; // Pulsing effect
          };
        });

      d3.select(this)
        .append("text")
        .attr("class", "process-count")
        .attr("x", 15)
        .attr("y", -12)
        .attr("text-anchor", "middle")
        .attr("font-size", "10px")
        .attr("fill", "#ffffff")
        .attr("font-weight", "bold")
        .text(d.data.processes.length)
        .attr("opacity", 0)
        .transition()
        .duration(400)
        .delay((d, i) => i * 50 + 350)
        .attr("opacity", 1);
    }
  });

  // Add lock icons
  nodeGroups.each(function(d) {
    if (d.data.isLocked) {
      d3.select(this)
        .append("path")
        .attr("class", "lock-icon")
        .attr("d", lockIconPath)
        .attr("fill", "rgba(0, 0, 0, 0.4)")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 1.5)
        .attr("opacity", 0)
        .transition()
        .duration(400)
        .delay((d, i) => i * 50 + 300)
        .attr("opacity", 1)
        .attrTween("transform", function() {
          return function(t) {
            return `rotate(${Math.sin(t * Math.PI * 2) * 5})`; // Slight rotation
          };
        });
    }
  });

  // Add blocked operation indicators
  nodeGroups.each(function(d) {
    if (d.data.isBlocked) {
      d3.select(this)
        .append("path")
        .attr("class", "blocked-icon")
        .attr("d", blockedIconPath)
        .attr("fill", "#ef4444")
        .attr("transform", "translate(0, -24)")
        .attr("opacity", 0)
        .transition()
        .duration(400)
        .delay((d, i) => i * 50 + 300)
        .attr("opacity", 0.8)
        .attrTween("transform", function() {
          const baseTransform = "translate(0, -24)";
          return function(t) {
            const scale = 0.9 + Math.sin(t * Math.PI * 2) * 0.1; // Pulsing scale
            return `${baseTransform} scale(${scale})`;
          };
        });
    }
  });

  // Add text labels
  nodeGroups.append("text")
    .attr("dy", 5)
    .attr("text-anchor", "middle")
    .text(d => d.data.name)
    .style("font-size", isMobileOrSmallScreen() ? "12px" : "14px")
    .style("fill", "#fff")
    .style("font-weight", "500")
    .style("opacity", 0)
    .style("pointer-events", "none") // Prevent text from blocking mouse events
    .style("user-select", "none")
    .style("text-shadow", "0 1px 3px rgba(0,0,0,0.3)")
    .transition()
    .duration(600)
    .delay((d, i) => i * 50 + 200)
    .style("opacity", 1);

  // Start flow animations
  startFlowParticleAnimation(linkPaths, g);
}

/**
 * Animate flow particles along the links between nodes
 * @param {Array} linkPaths - Array of link path information
 * @param {Object} container - D3 container element
 */
function startFlowParticleAnimation(linkPaths, container) {
  if (flowAnimationFrame) {
    cancelAnimationFrame(flowAnimationFrame);
    flowAnimationFrame = null;
  }

  if (linkPaths.length === 0) return;

  const maxParticles = Math.min(linkPaths.length * 2, 10); // Limit number of particles
  flowParticles = [];

  for (let i = 0; i < maxParticles; i++) {
    const pathIdx = Math.floor(Math.random() * linkPaths.length);
    const path = linkPaths[pathIdx].path;

    const particle = container.append("circle")
      .attr("class", "flow-particle")
      .attr("r", 3 + Math.random() * 2) // Randomize particle size
      .attr("fill", nodeColors[Math.floor(Math.random() * nodeColors.length)]) // Random color
      .style("filter", "blur(1px)"); // Blur for softer effect

    flowParticles.push({
      element: particle,
      path: path,
      progress: Math.random(), // Start at random point on path
      speed: 0.001 + Math.random() * 0.002 // Randomize speed
    });
  }

  function animateFlowParticles() {
    flowParticles.forEach(particle => {
      particle.progress += particle.speed;

      if (particle.progress >= 1) {
        particle.progress = 0; // Reset to start of path
        // Optionally switch to a different random path sometimes
        if (Math.random() < 0.3 && linkPaths.length > 1) {
          let newPathIdx;
          do {
            newPathIdx = Math.floor(Math.random() * linkPaths.length);
          } while (particle.path === linkPaths[newPathIdx].path); // Ensure different path
          particle.path = linkPaths[newPathIdx].path;
        }
      }

      const point = particle.path.getPointAtLength(particle.path.getTotalLength() * particle.progress);

      particle.element
        .attr("cx", point.x)
        .attr("cy", point.y);
    });

    flowAnimationFrame = requestAnimationFrame(animateFlowParticles);
  }

  flowAnimationFrame = requestAnimationFrame(animateFlowParticles);
}

/**
 * Display a tooltip showing process information
 * @param {Event} event - Mouse event
 * @param {Object} d - Node data
 */
function showProcessTooltip(event, d) {
  d3.select(".tooltip").remove(); // Remove any existing tooltips

  const tooltip = d3.select("body")
    .append("div")
    .attr("class", "tooltip")
    .style("left", (event.pageX + 15) + "px")
    .style("top", (event.pageY - 30) + "px");

  let content = `<div class="font-semibold mb-2 text-blue-300">Processes in "${d.data.name}"</div><ul class="text-sm space-y-1">`;
  // Iterate through actual process objects to get name and state
  if (d.data.processes && d.data.processes.length > 0) {
      d.data.processes.forEach(process => {
        const stateColor = process.state === 'running' ? 'bg-green-400' : process.state === 'blocked' ? 'bg-red-400' : process.state === 'completed' ? 'bg-blue-400' : 'bg-yellow-400';
        content += `<li class="flex items-center gap-2"><span class="inline-block w-2 h-2 rounded-full ${stateColor}"></span>${process.type ? `${process.type}: ` : ''}${process.name} (${process.state})</li>`;
      });
  } else {
      content += `<li class="text-gray-400 italic">No processes</li>`;
  }
  content += "</ul>";

  tooltip.html(content);
}

/**
 * Hide any active tooltips
 */
function hideTooltip() {
  d3.select(".tooltip")
    .transition()
    .duration(200)
    .style("opacity", 0)
    .remove();
}

/**
 * Highlight connections to a selected node
 * @param {Object} d - Node data
 */
function highlightConnections(d) {
  svg.selectAll(".link")
    .transition()
    .duration(200)
    .attr("opacity", 0.2) // Dim all links
    .attr("stroke-dasharray", "5, 5"); // Add dash

  svg.selectAll(".link")
    .filter(link => link.source.data.name === d.data.name || link.target.data.name === d.data.name)
    .transition()
    .duration(200)
    .attr("opacity", 1) // Highlight connected links
    .attr("stroke", "#3b82f6")
    .attr("stroke-width", 3)
    .attr("stroke-dasharray", "none");

  // Highlight sibling nodes
  if (d.parent) {
    svg.selectAll(".node")
      .filter(node => node.parent === d.parent && node !== d)
      .select("circle")
      .transition()
      .duration(200)
      .attr("stroke", "#10b981") // Green border for siblings
      .attr("stroke-width", 3);
  }

  // Add indicators for children (if any)
  if (d.children && d.children.length > 0) {
    svg.selectAll(".node")
      .filter(node => node.parent === d)
      .each(function() {
        d3.select(this)
          .append("circle")
          .attr("class", "relation-indicator")
          .attr("r", 4)
          .attr("fill", "#10b981")
          .attr("opacity", 0)
          .transition()
          .duration(300)
          .attr("opacity", 1);
      });
  }
}

/**
 * Reset highlights to default state
 */
function resetHighlights() {
  svg.selectAll(".link")
    .transition()
    .duration(200)
    .attr("opacity", 1)
    .attr("stroke", "#9ca3af")
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "5, 5");

  svg.selectAll(".node circle:not(.process-badge):not(.relation-indicator)")
    .transition()
    .duration(200)
    .attr("stroke", function(d) {
      return d3.color(d.data.color || nodeColors[0]).darker(0.8);
    })
    .attr("stroke-width", 2);

  // Remove relation indicators
  svg.selectAll(".relation-indicator")
    .transition()
    .duration(200)
    .attr("opacity", 0)
    .remove();
}

/**
 * Drag start handler
 */
function dragStarted(event, d) {
  d3.select(this).classed("dragging", true); // Add dragging class

  d3.select(this).select("circle")
    .transition()
    .duration(100)
    .attr("r", 28) // Enlarge on drag start
    .attr("fill", d => d3.color(d.data.color || nodeColors[0]).brighter(0.3));

  // Add a subtle drag trail effect
  for (let i = 0; i < 5; i++) {
    d3.select(this).append("circle")
      .attr("class", "drag-trail")
      .attr("r", 20 - i * 3)
      .attr("fill", d => d3.color(d.data.color || nodeColors[0]).brighter(0.2))
      .attr("opacity", 0.2 - i * 0.03)
      .attr("transform", `translate(${i * -3}, ${i * -3})`);
  }

  svg.on(".zoom", null); // Disable zoom during drag
}

/**
 * Drag move handler
 */
function dragging(event, d) {
  d3.select(this)
    .attr("transform", `translate(${event.x},${event.y})`);

  // Update drag trail position
  d3.select(this).selectAll(".drag-trail")
    .attr("transform", function(d, i) {
      return `translate(${(i + 1) * -3}, ${(i + 1) * -3})`;
    });
}

/**
 * Drag end handler - handles ambient operations (in/out)
 * This is now `enhancedDragEnded` in `enhanced-operations.js`
 */
// function dragEnded(event, d) { /* ... moved to enhanced-operations.js ... */ }


/**
 * Create a success effect animation
 * @param {number} x - X coordinate
 * @param {number} y - Y coordinate
 */
function createSuccessEffect(x, y) {
  const container = d3.select("body").append("div")
    .style("position", "absolute")
    .style("left", `${x}px`)
    .style("top", `${y}px`)
    .style("pointer-events", "none")
    .style("z-index", "9999");

  for (let i = 0; i < 3; i++) {
    container.append("div")
      .style("position", "absolute")
      .style("width", "10px")
      .style("height", "10px")
      .style("border-radius", "50%")
      .style("background", "rgba(74, 222, 128, 0.6)") // Green color for success
      .style("transform", "translate(-50%, -50%)")
      .style("box-shadow", "0 0 10px rgba(74, 222, 128, 0.8)")
      .transition()
      .delay(i * 100)
      .duration(800)
      .style("width", "80px")
      .style("height", "80px")
      .style("opacity", "0");
  }

  setTimeout(() => container.remove(), 1000); // Remove container after animation
}

/**
 * Create a warning/blocked effect animation
 * @param {number} x - X coordinate
 * @param {number} y - Y coordinate
 */
function createWarningEffect(x, y) {
  const container = d3.select("body").append("div")
    .style("position", "absolute")
    .style("left", `${x}px`)
    .style("top", `${y}px`)
    .style("pointer-events", "none")
    .style("z-index", "9999");

  container.append("div")
    .style("position", "absolute")
    .style("width", "30px")
    .style("height", "30px")
    .style("border-radius", "50%")
    .style("background", "#ef4444") // Red color for warning
    .style("color", "white")
    .style("display", "flex")
    .style("align-items", "center")
    .style("justify-content", "center")
    .style("font-weight", "bold")
    .style("transform", "translate(-50%, -50%)")
    .style("box-shadow", "0 0 10px rgba(239, 68, 68, 0.8)")
    .html("!") // Exclamation mark
    .transition()
    .duration(300)
    .style("transform", "translate(-50%, -50%) scale(1.2)") // Pop effect
    .transition()
    .duration(300)
    .style("transform", "translate(-50%, -50%) scale(1)")
    .transition()
    .delay(400)
    .duration(300)
    .style("opacity", "0");

  // Additional expanding circles for effect
  for (let i = 0; i < 2; i++) {
    container.append("div")
      .style("position", "absolute")
      .style("width", "10px")
      .style("height", "10px")
      .style("border-radius", "50%")
      .style("border", "2px solid #ef4444")
      .style("transform", "translate(-50%, -50%)")
      .transition()
      .delay(i * 150)
      .duration(600)
      .style("width", "60px")
      .style("height", "60px")
      .style("opacity", "0");
  }

  setTimeout(() => container.remove(), 1200);
}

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
  const processes = getAllProcesses(ambientInstance); // Pass the specific ambient to limit search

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
  showCode(d.data.name, currentOperationStatus || "default"); // Default to 'default' if no operation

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

  // 4. Add Ambient (child)
  menu.append("div")
    .text("➕ Add Ambient (Child)")
    .attr("class", "context-menu-item")
    .on("click", () => {
      const name = prompt(`Enter name for new ambient under "${nodeName}"`);
      if (!name) return;
      const type = prompt(`Enter type for new ambient (Ambient, Host, Autonomous, Messenger, Controlled, Greedy, Monitored, Disconnected):`, "Ambient");
      let itinerary = [];
      let originator = null;
      if (type === "Autonomous") {
          const itineraryStr = prompt("Enter itinerary (comma-separated host names, e.g., HostB,HostC):", "");
          if (itineraryStr) itinerary = itineraryStr.split(',').map(s => s.trim());
      } else if (type === "Monitored" || type === "Controlled") { // Controlled Agent needs an originator to be recalled by
          originator = prompt("Enter originator ambient name (e.g., root):", "root");
      }

      const success = applyCreateOperation(name, nodeName, type, itinerary, originator);
      if (success) {
        showEnhancedNotification("Ambient Created", `"${name}" (${type}) added under "${nodeName}"`, "success");
        visualize();
        updateHistory();
        updateThreadVisualization();
      } else {
          // Error message already shown by applyCreateOperation
      }
      removeContextMenu();
    });

  // 5. Add Process
  menu.append("div")
    .text("🧬 Add Process")
    .attr("class", "context-menu-item")
    .on("click", () => {
      const processName = prompt(`Enter process name to add to "${nodeName}"`);
      if (!processName) return;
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

  // Recall Controlled Agent (usually from an Originator Ambient)
  // This would typically be a capability of the 'root' or a specific 'Originator' ambient
  // For demonstration, let's allow 'root' to initiate recall of a ControlledAgent
  if (nodeName === "root") { // Assuming 'root' is our originator
      const controlledAgents = getAllProcesses().filter(p => p.ambient.type === "Controlled");
      if (controlledAgents.length > 0) {
          menu.append("div").attr("class", "context-menu-separator");
          const recallMenu = menu.append("div")
              .text("↩️ Recall Controlled Agent")
              .attr("class", "context-menu-item")
              .on("click", () => {
                  // Show sub-menu or prompt to select which controlled agent to recall
                  const agentNames = controlledAgents.map(p => p.ambient.name).join(", ");
                  const agentToRecall = prompt(`Enter name of Controlled Agent to recall (${agentNames}):`, controlledAgents[0].ambient.name);
                  if (agentToRecall) {
                      // The 'recall' operation targets the ControlledAgent, but the 'value' is the originator's home (root)
                      applyOperation("recall", agentToRecall, "root");
                  }
                  removeContextMenu();
              });
      }
  }

  // Messenger Agent - Inject Forwarding Instructions
  if (ambientInstance instanceof MessengerAgentAmbient) {
    menu.append("div").attr("class", "context-menu-separator");
    menu.append("div")
        .text("➡️ Inject Forwarding (Dest) Ambient")
        .attr("class", "context-menu-item")
        .on("click", () => {
            const itineraryStr = prompt(`Enter itinerary for ${nodeName} (comma-separated host names, e.g., HostB,HostC):`, "");
            if (itineraryStr) {
                const destAmbientName = `dest_${itineraryStr.replace(/,/g, '_')}`; // Create a dest ambient name reflecting itinerary
                const destAmbient = new Ambient(destAmbientName, ambientInstance); // Create it directly as a child of the messenger
                showEnhancedNotification("Forwarding Instruction", `Injected forwarding instruction into ${nodeName}.`, "info");
                visualize();
                updateHistory();
                updateThreadVisualization();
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
}

// Prevent the default right-click menu in the graph area
document.getElementById("graph")?.addEventListener("contextmenu", function(e) {
  e.preventDefault();
});