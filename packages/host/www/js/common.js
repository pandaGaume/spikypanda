// SpikyPanda — Shared utility functions

var spSharedHeroUrl = new URL("../images/spikyPanda.png", document.currentScript.src).href;

/**
 * Sets the hero background image on `.sample-hero`.
 * Uses the declared image, wallpaper link or local `hero.png`, then the shared fallback.
 */
function spInitHero() {
    var hero = document.querySelector(".sample-hero");
    if (!hero) return;
    var wallpaper = hero.querySelector(".wallpaper-btn");
    var local = new Image();
    local.onload = function () {
        hero.style.backgroundImage = "url(" + JSON.stringify(local.src) + ")";
    };
    local.onerror = function () {
        hero.style.backgroundImage = "url(" + JSON.stringify(spSharedHeroUrl) + ")";
    };
    local.src = hero.getAttribute("data-hero") || (wallpaper ? wallpaper.href : "hero.png");
}

document.addEventListener("DOMContentLoaded", spInitHero);

function spLog(logEl, msg) {
    logEl.textContent += msg + "\n";
    logEl.scrollTop = logEl.scrollHeight;
}

function spSetStatus(el, msg) {
    el.textContent = msg;
}

function spSetProgress(el, pct) {
    el.style.width = pct + "%";
}

function oneHot(label, n) {
    const v = new Array(n).fill(0);
    v[label] = 1;
    return v;
}

function argmax(arr) {
    let best = 0;
    for (let i = 1; i < arr.length; i++) {
        if (arr[i] > arr[best]) best = i;
    }
    return best;
}

/** Display the selected model's weights and biases without allocating it. */
function spSetModelParameterCount(value) {
    const element = document.getElementById("modelParameterCount");
    if (element) element.textContent = typeof value === "number" ? value.toLocaleString("en-US") : value;
}

/** Count the single recurrent layer and its dense output, including gate biases. */
function spCountRnnParameters(inputSize, hiddenSize, outputSize, cellType) {
    const gates = String(cellType).toLowerCase() === "gru" ? 3 : 4;
    return gates * hiddenSize * (inputSize + hiddenSize + 1) + outputSize * (hiddenSize + 1);
}

/** Count the active transformer path, including learned tokens and LayerNorms. */
function spCountVitParameters(config, mode) {
    const patchPixels = config.patchSize * config.patchSize * config.channels;
    const patches = (config.width / config.patchSize) * (config.height / config.patchSize);
    const embed = config.embedDim;
    const mlp = embed * config.mlpRatio;
    const backbone = patchPixels * embed + (patches + 3) * embed +
        config.numBlocks * (4 * embed * embed + 2 * embed * mlp + 9 * embed + mlp);
    return backbone + (embed + 1) * (mode === "mae" ? patchPixels : config.numClasses);
}

/** Shared preset description; dimensions and counts follow CnnBuilder. */
function spCnnPresetLayers(preset, autoencoder) {
    if (autoencoder) {
        if (preset === "tiny") return [{ filters: 8, kernel: 3 }];
        if (preset === "small") return [{ filters: 8, kernel: 3 }, { filters: 16, kernel: 3 }];
        if (preset === "standard") return [{ filters: 8, kernel: 5 }, { filters: 16, kernel: 3 }, { filters: 32, kernel: 3 }];
    } else {
        if (preset === "fast") return [{ filters: 4, kernel: 3 }];
        if (preset === "balanced") return [{ filters: 8, kernel: 5 }];
        if (preset === "accuracy") return [{ filters: 16, kernel: 5 }, { filters: 32, kernel: 5 }];
    }
    throw new Error("Unknown model preset: " + preset);
}

/** Count shared convolution filters and the final dense classification layer. */
function spCountCnnPresetParameters(preset, config) {
    let width = config.width;
    let height = config.height;
    let channels = config.channels;
    let total = 0;
    spCnnPresetLayers(preset, false).forEach(function (layer) {
        total += layer.filters * (layer.kernel * layer.kernel * channels + 1);
        width = Math.floor((width - layer.kernel + 1) / 2);
        height = Math.floor((height - layer.kernel + 1) / 2);
        channels = layer.filters;
    });
    return total + config.numClasses * (width * height * channels + 1);
}

/** Count the mirrored autoencoder, or only the encoder exported for inference. */
function spCountAutoencoderPresetParameters(preset, config, mode) {
    let width = config.width;
    let height = config.height;
    let channels = config.channels;
    let encoder = 0;
    let decoder = 0;
    spCnnPresetLayers(preset, true).forEach(function (layer) {
        const kernelWeights = layer.kernel * layer.kernel * channels * layer.filters;
        encoder += kernelWeights + layer.filters;
        decoder += kernelWeights + channels;
        width = Math.floor(width / 2);
        height = Math.floor(height / 2);
        channels = layer.filters;
    });
    const flat = width * height * channels;
    encoder += config.latentDim * (flat + 1);
    return mode === "encoder" ? encoder : encoder + flat * (config.latentDim + 1) + decoder;
}

/** Stereo branches share filters; cross weights are shared across disparities. */
function spCountStereoPresetParameters(preset) {
    if (preset !== "tiny" && preset !== "small") throw new Error("Unknown model preset: " + preset);
    let size = preset === "tiny" ? 16 : 32;
    let channels = 1;
    let total = 0;
    const filters = preset === "tiny" ? [8] : [8, 16];
    filters.forEach(function (count) {
        total += count * (9 * channels + 1) + count;
        size -= 2;
        channels = count;
    });
    const outputs = size * size;
    return total + outputs * (outputs * channels + 1);
}

/** Count serialized ONNX coefficients once, even when several ops reuse them. */
function spCountOnnxParameters(model) {
    const seen = new Set();
    let total = 0;
    (model.initializers || []).forEach(function (tensor) {
        const key = tensor.name || tensor;
        if (seen.has(key)) return;
        seen.add(key);
        total += tensor.dims.reduce(function (size, dimension) { return size * dimension; }, 1);
    });
    return total;
}

/**
 * Count a built model's active coefficients. Routing links, copied convolution
 * biases, input placeholders and unused transformer heads are excluded.
 */
function spCountGraphParameters(graph, mode) {
    const arrays = new Set();
    function countArray(value) {
        if (!value || arrays.has(value)) return 0;
        arrays.add(value);
        if (ArrayBuffer.isView(value)) return value.length || 0;
        if (!Array.isArray(value)) return 0;
        return value.reduce(function (sum, entry) {
            return sum + (typeof entry === "number" ? 1 : countArray(entry));
        }, 0);
    }
    if (graph.blockWeights && graph.patchEmbedWeights) {
        let total = countArray(graph.patchEmbedWeights) + countArray(graph.patchEmbedBias) +
            countArray(graph.classTokenValues) + countArray(graph.positionalEmbeddings);
        graph.blockWeights.forEach(function (block) {
            Object.keys(block).forEach(function (key) { total += countArray(block[key]); });
        });
        graph.layerNorms.forEach(function (norm) { total += countArray(norm.gamma) + countArray(norm.beta); });
        return total + (mode === "mae"
            ? countArray(graph.patchDecoderWeights) + countArray(graph.patchDecoderBias)
            : countArray(graph.headWeights) + countArray(graph.headBias));
    }

    const kernels = new Set();
    const crossKernels = new Set(graph.crossKernels || []);
    let total = 0;
    function countKernel(kernel) {
        if (!kernel || kernels.has(kernel)) return;
        kernels.add(kernel);
        total += countArray(kernel.weights);
        if (!crossKernels.has(kernel) && typeof kernel.bias === "number") total++;
    }
    new Set(graph.links || []).forEach(function (link) {
        if (link.kernel) {
            countKernel(link.kernel);
        } else if (link.kernel === null && link.ofin && link.ofin.layerType !== "dense") {
            return;
        } else if (link.weights) {
            total += countArray(link.weights);
        } else if (typeof link.weight === "number") {
            total++;
        }
    });
    const inputs = new Set(graph.inputs || []);
    new Set(graph.nodes || []).forEach(function (node) {
        if (inputs.has(node)) return;
        if (typeof node.biasForget === "number") total += 4;
        else if (typeof node.biasReset === "number") total += 3;
        else if (typeof node.bias === "number" && (!node.layerType || node.layerType === "dense")) total++;
    });
    return total;
}

// =============================================================================
// Best-weights checkpointing for SpikyPanda graphs.
//
// These helpers snapshot every learnable parameter of a graph (synapse weights
// and neuron biases) into a plain JS object and restore them later. Combined
// with `spCreateCheckpointer` they implement the standard "save best weights
// seen so far, restore before test" pattern used by the MOx sample and
// available to any other sample that trains an RNN, MLP, CNN or ViT.
//
// Supported neuron types (discovered via duck typing on public fields):
//   - Plain Neuron (input / pass-through)    : no learnable params
//   - MlpNeuron, CnnNeuron, VitNeuron          : `bias: number`
//   - LstmNeuron : `biasForget, biasInput, biasCandidate, biasOutput`
//   - GruNeuron  : `biasReset,  biasUpdate, biasCandidate`
//
// Supported synapse types:
//   - Plain Synapse / MlpSynapse  : `weight: number`
//   - RnnSynapse / VitSynapse     : `weights: number[]` (per-gate / per-head)
//   - CnnSynapse with shared kernel : `kernel.weights: number[]`, saved once
//     per unique kernel object (sharing is preserved on restore).
//
// All new SpikyPanda neuron/synapse types that follow the same naming
// convention work automatically without changes here.
// =============================================================================

/**
 * Snapshot every learnable parameter of `graph` into a plain object.
 * The returned object is self-contained and can be passed later to
 * `spRestoreWeights(graph, snap)`.
 */
function spSnapshotWeights(graph) {
    const synSnap = new Array(graph.links.length);
    const kernelSnap = new Map(); // kernel object -> weights array snapshot

    for (let i = 0; i < graph.links.length; i++) {
        const syn = graph.links[i];
        if (!syn) { synSnap[i] = null; continue; }

        // CNN shared kernel: snapshot the kernel once per unique kernel object.
        if (syn.kernel && Array.isArray(syn.kernel.weights)) {
            if (!kernelSnap.has(syn.kernel)) {
                kernelSnap.set(syn.kernel, syn.kernel.weights.slice());
            }
            synSnap[i] = { type: "kernel" };
            continue;
        }

        if (Array.isArray(syn.weights)) {
            // RnnSynapse, VitSynapse: own per-gate / per-head weight array.
            synSnap[i] = { type: "weights", val: syn.weights.slice() };
        } else if (typeof syn.weight === "number") {
            // Plain Synapse / MlpSynapse / fallback CnnSynapse with no kernel.
            synSnap[i] = { type: "weight", val: syn.weight };
        } else {
            synSnap[i] = null;
        }
    }

    const neuronSnap = new Array(graph.nodes.length);
    for (let i = 0; i < graph.nodes.length; i++) {
        const n = graph.nodes[i];
        if (!n) { neuronSnap[i] = null; continue; }
        if ("biasForget" in n) {
            neuronSnap[i] = {
                type: "lstm",
                bf: n.biasForget, bi: n.biasInput,
                bc: n.biasCandidate, bo: n.biasOutput,
            };
        } else if ("biasReset" in n) {
            neuronSnap[i] = {
                type: "gru",
                br: n.biasReset, bu: n.biasUpdate, bc: n.biasCandidate,
            };
        } else if ("bias" in n) {
            neuronSnap[i] = { type: "scalar", b: n.bias };
        } else {
            neuronSnap[i] = null; // pass-through input neuron
        }
    }

    return { syn: synSnap, kernels: kernelSnap, neu: neuronSnap };
}

/**
 * Restore a snapshot produced by `spSnapshotWeights` back into `graph`.
 * Mutates the graph in place. The snapshot and graph must refer to the same
 * topology (synapse and node arrays in the same order).
 */
function spRestoreWeights(graph, snap) {
    // Shared kernels first, so CNN synapses all see the restored weights.
    if (snap.kernels && snap.kernels.forEach) {
        snap.kernels.forEach(function (savedWeights, kernelObj) {
            for (let k = 0; k < savedWeights.length; k++) {
                kernelObj.weights[k] = savedWeights[k];
            }
        });
    }

    for (let i = 0; i < graph.links.length; i++) {
        const s = snap.syn[i];
        if (!s) continue;
        const syn = graph.links[i];
        if (s.type === "kernel") continue; // handled above
        if (s.type === "weights") {
            for (let g = 0; g < s.val.length; g++) syn.weights[g] = s.val[g];
        } else if (s.type === "weight") {
            syn.weight = s.val;
        }
    }

    for (let i = 0; i < graph.nodes.length; i++) {
        const s = snap.neu[i];
        if (!s) continue;
        const n = graph.nodes[i];
        if (s.type === "lstm") {
            n.biasForget = s.bf; n.biasInput = s.bi;
            n.biasCandidate = s.bc; n.biasOutput = s.bo;
        } else if (s.type === "gru") {
            n.biasReset = s.br; n.biasUpdate = s.bu; n.biasCandidate = s.bc;
        } else if (s.type === "scalar") {
            n.bias = s.b;
        }
    }
}

/**
 * Create a best-weights checkpointer for `graph`. Call `update(epoch, avgLoss)`
 * after each epoch, then `restore()` once at the end of training. The
 * checkpointer keeps the graph in its best-so-far state automatically.
 *
 * Options:
 *   - warmup: ignore improvements during the first N epochs (default 5).
 *             Useful to skip the chaotic early phase of training.
 *
 * Example:
 *   const ckpt = spCreateCheckpointer(graph, { warmup: 5 });
 *   for (let e = 0; e < epochs; e++) {
 *       const avgLoss = runOneEpoch();
 *       const isNewBest = ckpt.update(e, avgLoss);
 *       log(`Epoch ${e+1} - ${avgLoss.toFixed(6)}${isNewBest ? " *" : ""}`);
 *   }
 *   const info = ckpt.restore();  // { bestEpoch, bestLoss, hasCheckpoint }
 *   if (info.hasCheckpoint) log(`Restored epoch ${info.bestEpoch}`);
 */
function spCreateCheckpointer(graph, opts) {
    opts = opts || {};
    const warmup = (opts.warmup !== undefined) ? opts.warmup : 5;
    let bestLoss = Infinity;
    let bestEpoch = -1;
    let bestSnap = null;
    return {
        /**
         * Update the checkpointer with a fresh epoch loss. Snapshots the graph
         * if this is a new best (and we are past the warmup window).
         * Returns true if a new best was recorded.
         */
        update: function (epoch, avgLoss) {
            if (epoch < warmup) return false;
            if (avgLoss < bestLoss) {
                bestLoss = avgLoss;
                bestEpoch = epoch + 1;
                bestSnap = spSnapshotWeights(graph);
                return true;
            }
            return false;
        },
        /**
         * Restore the best weights into the graph and return summary info:
         *   { bestEpoch, bestLoss, hasCheckpoint }.
         * Safe to call even if no checkpoint was ever taken (no-op).
         */
        restore: function () {
            if (bestSnap !== null) {
                spRestoreWeights(graph, bestSnap);
            }
            return {
                bestEpoch: bestEpoch,
                bestLoss: bestLoss,
                hasCheckpoint: bestSnap !== null,
            };
        },
        /** Current best loss seen since training started. */
        getBestLoss: function () { return bestLoss; },
        /** Epoch (1-based) at which the best loss was observed. */
        getBestEpoch: function () { return bestEpoch; },
    };
}
