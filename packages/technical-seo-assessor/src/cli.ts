#!/usr/bin/env bun
import { Option, program } from 'commander';
import { assessTechnicalSEO } from './index.js';
import {
  formatErrorMessage,
  type OutputFormat,
  validateOutputPath,
  writeAssessmentOutput,
} from '@hustlelaunch/assessor-shared';

program
  .name('technical-seo-assessor')
  .description('Assess technical SEO health of a website')
  .version('1.0.0')
  .argument('<url>', 'URL or domain to assess')
  .addOption(
    new Option('-f, --format <format>', 'Output format')
      .choices(['json', 'pretty'])
      .default('json'),
  )
  .option('-o, --output <file>', 'Write output to file')
  .action(async (url: string, options: { format: OutputFormat; output?: string }) => {
    try {
      validateOutputPath(options.output);
      const result = await assessTechnicalSEO(url);
      process.exitCode = await writeAssessmentOutput(result, options);
    } catch (error) {
      console.error(`Error: ${formatErrorMessage(error)}`);
      process.exitCode = 1;
    }
  });

await program.parseAsync();
