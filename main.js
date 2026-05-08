/**
 * main.js - Main entry point for the Ambient Calculus Simulator
 * Implements the distributed computing aspects described in the research paper
 */

// Configuration for the simulator
const config = {
    enableThreadSimulation: true // Enable thread simulation for processes
  };

  // Initialize the application when DOM is loaded
  document.addEventListener("DOMContentLoaded", () => {
    // Set up file input handler
    document.getElementById("fileInput").addEventListener("change", handleFile);

    // Remove ARC related buttons and handlers as per the context (client-side simulation)
    // document.getElementById("connectButton").addEventListener("click", connectToARC);
    // document.getElementById("disconnectButton").addEventListener("click", disconnectFromARC);
    // document.getElementById("listAmbients").addEventListener("click", listRemoteAmbients);

    // Initialize the tree and visualization
    resetTree();
    visualize();

    // Add initial animation to the graph container
    const graphContainer = document.getElementById("graph");
    graphContainer.style.opacity = "0";
    graphContainer.style.transform = "scale(0.95)";

    setTimeout(() => {
      graphContainer.style.transition = "all 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)";
      graphContainer.style.opacity = "1";
      graphContainer.style.transform = "scale(1)";
    }, 300);

    // Initialize thread visualization
    initializeThreadVisualization();

    // Handle window resize events
    window.addEventListener("resize", debounce(() => {
      const graphContainer = document.getElementById("graph");
      const { width, height } = graphContainer.getBoundingClientRect();

      if (svg) {
        svg.attr("viewBox", `0 0 ${width} ${height}`);
      }

      visualize();
    }, 250));

    // Initialize tab functionality
    setupTabs();

    // Hide the feature banner related to ARC (if it exists)
    const featureBanner = document.getElementById("featureBanner");
    if (featureBanner) {
        featureBanner.style.display = 'none';
    }

    // Set up zoom control buttons
    document.getElementById('zoomIn').addEventListener('click', function() {
        if (zoomBehavior) {
          const currentTransform = d3.zoomTransform(svg.node());
          svg.transition().duration(300).call(
            zoomBehavior.transform,
            currentTransform.scale(1.3)
          );
        }
    });

    document.getElementById('zoomOut').addEventListener('click', function() {
        if (zoomBehavior) {
          const currentTransform = d3.zoomTransform(svg.node());
          svg.transition().duration(300).call(
            zoomBehavior.transform,
            currentTransform.scale(1 / 1.3)
          );
        }
    });

    document.getElementById('resetZoom').addEventListener('click', function() {
        if (zoomBehavior) {
          const graphRect = document.getElementById('graph').getBoundingClientRect();
          const width = graphRect.width;
          const height = graphRect.height;
          svg.transition().duration(300).call(
            zoomBehavior.transform,
            d3.zoomIdentity.translate(width / 2, height / 6).scale(1) // Center and default scale
          );
        }
    });

    // Dark mode toggle
    document.getElementById('toggleDarkMode').addEventListener('click', toggleDarkMode);
    // Apply saved dark mode preference
    if (localStorage.getItem('darkMode') === 'true') {
        document.body.classList.add('dark-mode');
        const toggleButton = document.getElementById('toggleDarkMode');
        if (toggleButton) {
            const buttonSpan = toggleButton.querySelector('span');
            if (buttonSpan) buttonSpan.textContent = 'Light Theme';
        }
    }
  });


/**
 * Initialize the process thread visualization
 */
function initializeThreadVisualization() {
    const threadsContainer = document.getElementById("threadsContainer");
    if (!threadsContainer) return;

    // Ensure the list element exists within the container
    let threadsList = document.getElementById("threadsList");
    if (!threadsList) {
        threadsList = document.createElement("div");
        threadsList.id = "threadsList";
        threadsList.className = "text-gray-700 max-h-[250px] overflow-y-auto"; // Add max-height and overflow
        threadsContainer.appendChild(threadsList);
    }
    threadsList.innerHTML = ""; // Clear existing list content for re-initialization

    // Update thread visualization periodically
    setInterval(updateThreadVisualization, 500); // More frequent update
}

/**
 * Update the process thread visualization
 */
function updateThreadVisualization() {
    const threadsList = document.getElementById("threadsList");
    const activeThreadsCountSpan = document.getElementById("activeThreadsCount");
    if (!threadsList || !activeThreadsCountSpan) return;

    // Get all Process instances from the ambient tree
    const allProcesses = getAllProcesses();

    threadsList.innerHTML = ""; // Clear existing list
    let activeCount = 0;

    if (allProcesses.length === 0) {
      threadsList.innerHTML = '<div class="text-gray-500 italic p-4">No active processes</div>';
    } else {
        allProcesses.forEach((process) => {
          if (process.state !== 'completed') {
            activeCount++;
          }
          const threadItem = document.createElement("div");
          threadItem.className = "thread-item p-3 bg-white rounded-lg shadow mb-2 hover:bg-blue-50 transition";

          let stateColorClass;
          let stateText;
          switch (process.state) {
              case 'running': stateColorClass = 'bg-green-500'; stateText = 'Running'; break;
              case 'blocked': stateColorClass = 'bg-red-500'; stateText = 'Blocked'; break;
              case 'completed': stateColorClass = 'bg-blue-500'; stateText = 'Completed'; break;
              case 'ready':
              default: stateColorClass = 'bg-yellow-500'; stateText = 'Ready'; break;
          }

          const ambientName = process.ambient ? process.ambient.name : 'Unknown';
          const processType = process.type || 'Process'; // Display agent type if applicable

          threadItem.innerHTML = `
            <div class="flex justify-between items-center">
              <div class="flex items-center">
                <span class="inline-block w-3 h-3 rounded-full ${stateColorClass} mr-2"></span>
                <span class="font-medium text-gray-900">${processType}: ${process.name}</span>
                <span class="text-sm text-gray-500 ml-2">in ambient ${ambientName}</span>
              </div>
              <span class="text-xs px-2 py-1 rounded bg-gray-200 uppercase">${stateText}</span>
            </div>
          `;
          threadsList.appendChild(threadItem);
        });
    }
    activeThreadsCountSpan.textContent = `${activeCount} Active`;
}

/**
 * Recursively collects all Process instances from the ambient tree.
 * @param {Ambient} node - The current ambient node to traverse.
 * @param {Array<Process>} results - Accumulator for process instances.
 * @returns {Array<Process>} List of all process instances.
 */
function getAllProcesses(node = ambientTree, results = []) {
    if (!node) return results;

    // Add processes directly attached to this ambient node
    if (node.processes && node.processes.length > 0) {
        node.processes.forEach(p => results.push(p));
    }

    // Recursively traverse children
    if (node.children && node.children.length > 0) {
        node.children.forEach(child => {
            getAllProcesses(child, results);
        });
    }
    return results;
}


/**
 * Export the current ambient tree to notation format
 */
function exportNotation() {
    if (!ambientTree) {
      showEnhancedNotification("Error", "No ambient tree to export", "error");
      return;
    }

    const notation = getAmbientCalculusNotation();

    // Create a dialog to display the notation
    const dialog = document.createElement("div");
    dialog.className = "fixed inset-0 flex items-center justify-center z-50";
    dialog.innerHTML = `
      <div class="fixed inset-0 bg-black bg-opacity-50" onclick="this.parentElement.remove()"></div>
      <div class="bg-white rounded-lg shadow-xl p-6 m-4 max-w-xl w-full max-h-[80vh] overflow-y-auto relative z-10">
        <h3 class="text-xl font-semibold mb-4">Ambient Calculus Notation</h3>
        <pre class="bg-gray-100 p-4 rounded-lg overflow-auto text-sm font-mono mb-4 max-h-[400px]">${notation}</pre>
        <div class="flex justify-end">
          <button id="copyNotation" class="mr-2 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition">Copy</button>
          <button onclick="this.closest('.fixed').remove()" class="px-4 py-2 bg-gray-300 text-gray-800 rounded hover:bg-gray-400 transition">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);

    // Add copy functionality
    document.getElementById("copyNotation").addEventListener("click", () => {
      navigator.clipboard.writeText(notation);
      showEnhancedNotification("Copied", "Ambient notation copied to clipboard", "success");
    });
}

/**
 * Display the documentation panel with background information
 */
function showDocumentation() {
    const dialog = document.createElement("div");
    dialog.className = "fixed inset-0 flex items-center justify-center z-50";
    dialog.innerHTML = `
      <div class="fixed inset-0 bg-black bg-opacity-50" onclick="this.parentElement.remove()"></div>
      <div class="bg-white rounded-lg shadow-xl p-6 m-4 max-w-4xl w-full max-h-[90vh] overflow-y-auto relative z-10">
        <h2 class="text-2xl font-semibold mb-4">Ambient Calculus Documentation</h2>

        <div class="mb-6">
          <h3 class="text-lg font-semibold mb-2">Overview</h3>
          <p class="mb-2">
            This simulator implements the Ambient Calculus as described in the paper "A Scheme for Implementing
            Ambient Calculus over an ARC Framework" by E. Vasudeva and Rushikesh K. Joshi [cite: 1, 1-2].
          </p>
          <p>
            Ambient Calculus provides a mathematical framework for modeling concurrent and mobile systems that
            operate across administrative domains, which may be distributed over the Internet[cite: 1, 4].
          </p>
        </div>

        <div class="mb-6">
          <h3 class="text-lg font-semibold mb-2">Key Concepts</h3>
          <ul class="list-disc ml-6 space-y-2">
            <li><span class="font-medium">Ambients</span>: Bounded computational spaces that can contain other ambients and processes[cite: 1, 10, 20].</li>
            <li><span class="font-medium">Processes</span>: Control agents that run inside ambients and can execute operations[cite: 1, 21].</li>
            <li><span class="font-medium">Operations</span>: Actions that ambients can perform: [cite: 1, 21]
              <ul class="list-disc ml-6 mt-1">
                <li><code>in m</code>: Move into a sibling ambient named m [cite: 1, 28]</li>
                <li><code>out m</code>: Move out of a parent ambient named m [cite: 1, 23]</li>
                <li><code>open m</code>: Dissolve a child ambient named m [cite: 1, 31]</li>
              </ul>
            </li>
            <li><span class="font-medium">Capabilities</span>: Controls that determine when operations can be performed [cite: 125, 199]</li>
            <li><span class="font-medium">Agent Abstractions</span>: Six types of mobile agents with distinct mobility and interaction patterns[cite: 125, 146]:
              <ul class="list-disc ml-6 mt-1">
                <li>Autonomous Agent [cite: 125, 158]</li>
                <li>Messenger Agent [cite: 125, 159]</li>
                <li>Controlled Agent [cite: 125, 160]</li>
                <li>Greedy Agent [cite: 125, 160]</li>
                <li>Phoenix Agent [cite: 125, 164]</li>
                <li>Disconnected Agent [cite: 125, 165]</li>
              </ul>
            </li>
          </ul>
        </div>

        <div class="mb-6">
          <h3 class="text-lg font-semibold mb-2">Implementation Details</h3>
          <p class="mb-2">
            This implementation simulates the core Ambient Calculus operations and agent abstractions in a pure JavaScript environment, inspired by the concepts from the research papers.
          </p>
          <ul class="list-disc ml-6 space-y-1">
            <li><span class="font-medium">No Distributed ARC</span>: The distributed features of ARC are *not* implemented in this standalone JavaScript version. All "hosts" and "mobility" are simulated within the single browser environment.</li>
            <li><span class="font-medium">Agent Abstractions</span>: Each agent abstraction is implemented as a specialized Ambient or Process, demonstrating its characteristic behaviors.</li>
            <li><span class="font-medium">Thread Simulation</span>: Processes execute concurrently using JavaScript's asynchronous capabilities (setTimeout/setInterval) to simulate threads.</li>
            <li><span class="font-medium">Visualization</span>: Interactive D3.js visualization of the ambient hierarchy.</li>
          </ul>
        </div>

        <div class="mb-6">
          <h3 class="text-lg font-semibold mb-2">C# Class Structure</h3>
          <p class="mb-2">
            The simulator conceptually reflects the class hierarchy described in the paper[cite: 1, 41]:
          </p>
          <pre class="bg-gray-100 p-4 rounded-lg overflow-auto text-sm font-mono mb-2">
  abstract class AbstractAmbient {
      public Ambient parent;
      public AbstractAmbient(Ambient p) { parent=p; }
      abstract public void execute();
  }

  abstract class Process: AbstractAmbient {
      public Process(Ambient parent): base(parent) {
          // Create a separate thread to execute the process [cite: 1, 57]
          parent.addChild(this);
          Thread t = new Thread(new ThreadStart(execute));
      }
  }

  class Ambient: AbstractAmbient, IAmbient {
      Name name;
      // Collection of child ambients and processes [cite: 1, 64]

      public Ambient(Name n, Ambient parent): base(parent) {
          name=n;
          parent.addChild(this);
          Thread t = new Thread(new ThreadStart(execute)); // [cite: 1, 70]
      }

      public void inamb(Name n) {...} // [cite: 1, 71]
      public void outofamb(Name n){...} // [cite: 1, 72]
      public void open(Name n) {...} // [cite: 1, 73]
      public void addChild(AbstractAmbient p) {...} // [cite: 1, 74]

      public override void execute() {
          // Execute all children in parallel [cite: 1, 77]
      }
  }</pre>
        </div>

        <div class="flex justify-end">
          <button onclick="this.closest('.fixed').remove()" class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);
}

// Tab setup function moved here
function setupTabs() {
  const tabs = document.querySelectorAll('.tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

      tab.classList.add('active');
      const tabId = tab.getAttribute('data-tab');
      document.getElementById(tabId).classList.add('active');
    });
  });
}