import { readFileSync } from "fs";
import { resolve } from "path";
import { createContext, runInContext } from "vm";
import {
    ActivationFunctions,
    AutoencoderPreset,
    buildAutoencoderFromPreset,
    buildCnnFromPreset,
    CnnLayerType,
    CnnNeuron,
    CnnPreset,
    CnnSynapse,
    ConvKernel,
    MlpGraph,
    MlpNeuron,
    MlpSynapse,
    RnnBuilder,
    RnnCellType,
    SatBuilder,
    VitBuilder,
} from "spikypanda-core";
import { OnnxParser } from "../../dev/onnx/src/onnx/onnx-parser";

interface ParameterHelpers {
    spSetModelParameterCount(value: number | string): void;
    spCountRnnParameters(input: number, hidden: number, output: number, cellType: string): number;
    spCountGraphParameters(graph: unknown, mode?: string): number;
    spCountVitParameters(config: Record<string, number>, mode?: string): number;
    spCountCnnPresetParameters(preset: string, config: Record<string, number>): number;
    spCountAutoencoderPresetParameters(preset: string, config: Record<string, number>, mode?: string): number;
    spCountStereoPresetParameters(preset: string): number;
    spCountOnnxParameters(model: unknown): number;
}

const root = resolve(__dirname, "../../..");
const countElement = { textContent: "" };
const context = createContext({
    URL,
    Reflect,
    document: {
        currentScript: { src: "http://localhost:8080/js/common.js" },
        addEventListener: () => undefined,
        getElementById: (id: string) => id === "modelParameterCount" ? countElement : null,
    },
});
runInContext(readFileSync(resolve(root, "packages/host/www/js/common.js"), "utf8"), context);
const helpers = context as unknown as ParameterHelpers;

describe("example model parameter counts", () => {
    test("formats numbers and preserves loading messages", () => {
        helpers.spSetModelParameterCount(12345);
        expect(countElement.textContent).toBe("12,345");
        helpers.spSetModelParameterCount("Loading model...");
        expect(countElement.textContent).toBe("Loading model...");
    });

    test.each([RnnCellType.GRU, RnnCellType.LSTM])("%s preview matches the real gated graph", (cellType) => {
        const graph = new RnnBuilder().withInputSize(3).withHiddenSize(4).withOutputSize(2).withCellType(cellType).build();
        expect(helpers.spCountRnnParameters(3, 4, 2, cellType)).toBe(helpers.spCountGraphParameters(graph));
        expect(helpers.spCountGraphParameters(graph)).toBe(cellType === RnnCellType.GRU ? 106 : 138);
    });

    test("MLP input biases are placeholders rather than model parameters", () => {
        const nodes = Array.from({ length: 5 }, () => new MlpNeuron(0, ActivationFunctions.sigmoid));
        const links = [[0, 2], [1, 2], [0, 3], [1, 3], [2, 4], [3, 4]].map(([from, to]) => new MlpSynapse(nodes[from], nodes[to]));
        expect(helpers.spCountGraphParameters(new MlpGraph(nodes, links))).toBe(9);
    });

    test.each([CnnPreset.Fast, CnnPreset.Balanced, CnnPreset.Accuracy])("%s CNN preview counts shared filters once", (preset) => {
        const config = { width: 16, height: 16, channels: 1, numClasses: 3 };
        const graph = buildCnnFromPreset(preset, config);
        const actual = helpers.spCountGraphParameters(graph);
        expect(helpers.spCountCnnPresetParameters(preset, config)).toBe(actual);
        expect(helpers.spCountGraphParameters({
            nodes: graph.nodes,
            inputs: graph.inputs,
            links: [...graph.links, graph.links[0]],
            kernels: [...graph.kernels, graph.kernels[0]],
        })).toBe(actual);
    });

    test.each([AutoencoderPreset.Tiny, AutoencoderPreset.Small, AutoencoderPreset.Standard])("%s autoencoder and encoder previews match their graphs", (preset) => {
        const config = { width: 8, height: 8, channels: 2, latentDim: 3 };
        const result = buildAutoencoderFromPreset(preset, config);
        expect(helpers.spCountAutoencoderPresetParameters(preset, config)).toBe(helpers.spCountGraphParameters(result.autoencoder));
        expect(helpers.spCountAutoencoderPresetParameters(preset, config, "encoder")).toBe(helpers.spCountGraphParameters(result.encoder));
    });

    test.each(["vit", "sat"])("%s counts metadata, learned LayerNorms and only the active output path", (kind) => {
        const config = { width: 4, height: 4, channels: 2, patchSize: 2, embedDim: 4, numHeads: 2, numBlocks: 1, mlpRatio: 2, numClasses: 3 };
        const graph = kind === "vit"
            ? new VitBuilder().withConfig(config).build()
            : new SatBuilder().withConfig({ ...config, radius: 1 }).build();
        expect(graph.links).toHaveLength(0);
        expect(helpers.spCountVitParameters(config)).toBe(helpers.spCountGraphParameters(graph));
        expect(helpers.spCountVitParameters(config, "mae")).toBe(helpers.spCountGraphParameters(graph, "mae"));
        const classification = helpers.spCountGraphParameters(graph);
        graph.patchDecoderWeights!.push(1);
        expect(helpers.spCountGraphParameters(graph)).toBe(classification);
        graph.patchDecoderWeights!.pop();
        const reconstruction = helpers.spCountGraphParameters(graph, "mae");
        graph.headWeights.push(1);
        expect(helpers.spCountGraphParameters(graph, "mae")).toBe(reconstruction);
    });

    test("stereo shares both image branches and excludes unused cross-kernel bias", () => {
        const sharedKernels = [new ConvKernel(3, 3, 1), new ConvKernel(3, 3, 1)];
        const crossKernel = new ConvKernel(1, 1, 2);
        const inputs = Array.from({ length: 32 }, () => new CnnNeuron(CnnLayerType.Input));
        const left = [new CnnNeuron(CnnLayerType.Conv), new CnnNeuron(CnnLayerType.Conv)];
        const right = [new CnnNeuron(CnnLayerType.Conv), new CnnNeuron(CnnLayerType.Conv)];
        const dense = new CnnNeuron(CnnLayerType.Dense);
        const links = sharedKernels.flatMap((kernel, index) => [
            new CnnSynapse(inputs[0], left[index], kernel, 0),
            new CnnSynapse(inputs[1], right[index], kernel, 0),
        ]);
        links.push(new CnnSynapse(left[0], right[0], crossKernel, 0));
        links.push(new CnnSynapse(right[0], left[0], crossKernel, 1));
        links.push(...inputs.map((input) => new CnnSynapse(input, dense, null, -1, 0.1)));
        const graph = {
            nodes: [...inputs, ...left, ...right, dense],
            inputs,
            links,
            kernels: [...sharedKernels, crossKernel],
            crossKernels: [crossKernel],
        };
        expect(helpers.spCountGraphParameters(graph)).toBe(55);
        expect(helpers.spCountStereoPresetParameters("tiny")).toBe(307612);
        expect(helpers.spCountStereoPresetParameters("small")).toBe(9836552);
    });

    test.each([
        ["co2-mpc/models/co2_dynamics.onnx", 417],
        ["co2-vitals/models/co2_dynamics.onnx", 417],
        ["kws/models/kws_conv_tiny.onnx", 6028],
    ] as const)("counts the actual %s coefficients", (relativePath, expected) => {
        const parsed = OnnxParser.parse(new Uint8Array(readFileSync(resolve(root, "packages/host/www/samples", relativePath))));
        if (!parsed) throw new Error("Unable to parse sample model: " + relativePath);
        expect(helpers.spCountOnnxParameters(parsed)).toBe(expected);
        expect(helpers.spCountOnnxParameters({ initializers: [...parsed.initializers, parsed.initializers[0]] })).toBe(expected);
    });
});
