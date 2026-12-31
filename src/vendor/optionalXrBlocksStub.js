// XR Blocks exposes several optional integrations from its all-in-one bundle.
// The chemistry lab does not enable these backends; this tiny module lets Vite
// resolve their lazy imports without shipping unrelated media and model tools.
export default class OptionalIntegrationNotEnabled {}

export class AudioClassifier {}
export class FilesetResolver {}
export class ImageSegmenter {}
export class ObjectDetector {}
export class PoseLandmarker {}
export class SparkRenderer {}
export class SplatMesh {}
export class Text {}
