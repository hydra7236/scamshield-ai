import { readFile } from 'node:fs/promises';
import { SUPPORTED_LANGUAGES } from '../src/config.js';
import { analyzeMessageRules } from '../src/engines/messageEngine.js';
import { analyzeUrl } from '../src/engines/urlEngine.js';

const dataDirectory = new URL('../test-data/', import.meta.url);
const scamScoreThreshold = 30;

async function loadSamples(filename) {
  return JSON.parse(await readFile(new URL(filename, dataDirectory), 'utf8'));
}

async function loadImageSamples() {
  const samples = await loadSamples('images.json');
  return Promise.all(samples.map(async (sample) => {
    const image = await readFile(new URL(sample.image, dataDirectory));
    if (!image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      throw new Error(`Screenshot fixture ${sample.image} is not a PNG.`);
    }
    return sample;
  }));
}

function evaluateSample(sample, type, language = 'en') {
  const result = type === 'url' ? analyzeUrl(sample.url) : analyzeMessageRules(sample.text);
  const predictedScam = result.score >= scamScoreThreshold;
  const actualScam = sample.label === 'scam' || sample.label === 'suspicious';

  return {
    ...sample,
    type,
    language,
    score: result.score,
    predicted: predictedScam ? 'scam' : 'safe',
    actualScam,
    predictedScam,
    correct: actualScam === predictedScam,
  };
}

function calculateMetrics(results) {
  const truePositives = results.filter((result) => result.actualScam && result.predictedScam).length;
  const falsePositives = results.filter((result) => !result.actualScam && result.predictedScam).length;
  const falseNegatives = results.filter((result) => result.actualScam && !result.predictedScam).length;
  const accuracy = results.filter((result) => result.correct).length / results.length;

  return {
    accuracy,
    precision: truePositives + falsePositives === 0
      ? 0
      : truePositives / (truePositives + falsePositives),
    recall: truePositives + falseNegatives === 0
      ? 0
      : truePositives / (truePositives + falseNegatives),
  };
}

function printPercent(label, value) {
  console.log(`${label}: ${(value * 100).toFixed(1)}%`);
}

async function main() {
  const [messageSets, urls, imageSamples] = await Promise.all([
    Promise.all(SUPPORTED_LANGUAGES.map(async (language) => ({
      language,
      samples: await loadSamples(language === 'en' ? 'messages.json' : `messages.${language}.json`),
    }))),
    loadSamples('urls.json'),
    loadImageSamples(),
  ]);
  const results = [
    ...messageSets.flatMap(({ language, samples }) => (
      samples.map((sample) => evaluateSample(sample, 'message', language))
    )),
    ...urls.map((sample) => evaluateSample(sample, 'url')),
    ...imageSamples.map((sample) => evaluateSample(sample, 'image')),
  ];
  const metrics = calculateMetrics(results);
  const misclassified = results.filter((result) => !result.correct);
  const messageCount = messageSets.reduce((total, { samples }) => total + samples.length, 0);

  console.log(`Evaluated ${messageCount} messages, ${urls.length} URLs, and ${imageSamples.length} screenshot fixtures (${results.length} total).`);
  console.log(`Scam score threshold: ${scamScoreThreshold}`);
  printPercent('Accuracy', metrics.accuracy);
  printPercent('Precision', metrics.precision);
  printPercent('Recall', metrics.recall);
  console.log('\nMessage accuracy by language:');
  for (const language of SUPPORTED_LANGUAGES) {
    const languageResults = results.filter((result) => result.type === 'message' && result.language === language);
    printPercent(language, calculateMetrics(languageResults).accuracy);
  }
  printPercent('Screenshot text accuracy', calculateMetrics(
    results.filter((result) => result.type === 'image'),
  ).accuracy);
  console.log(`Target accuracy (85%): ${metrics.accuracy >= 0.85 ? 'PASS' : 'FAIL'}`);

  if (misclassified.length === 0) {
    console.log('\nMisclassified samples: none');
  } else {
    console.log(`\nMisclassified samples (${misclassified.length}):`);
    for (const sample of misclassified) {
      const content = sample.text ?? sample.url;
      console.log(
        `- [${sample.type}] ${sample.id}: expected ${sample.actualScam ? 'scam' : 'safe'}, `
        + `predicted ${sample.predicted} (score ${sample.score}); ${content}`,
      );
    }
  }

  if (metrics.accuracy < 0.85) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Evaluation failed:', error.message);
  process.exitCode = 1;
});
