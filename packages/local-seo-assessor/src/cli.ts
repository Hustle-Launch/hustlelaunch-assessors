#!/usr/bin/env bun
import { Option, program } from 'commander';
import { assessLocalSEO } from './index.js';
import {
  formatErrorMessage,
  type OutputFormat,
  validateOutputPath,
  writeAssessmentOutput,
} from '@hustlelaunch/assessor-shared';

program
  .name('local-seo-assessor')
  .description('Assess local SEO health of a business website')
  .version('1.0.0')
  .argument('<url>', 'URL or domain to assess')
  .option('-n, --business-name <name>', 'Business name override for NAP reporting')
  .addOption(
    new Option('-f, --format <format>', 'Output format')
      .choices(['json', 'pretty'])
      .default('json'),
  )
  .option('-o, --output <file>', 'Write output to file')
  .action(
    async (
      url: string,
      options: { businessName?: string; format: OutputFormat; output?: string },
    ) => {
      try {
        validateOutputPath(options.output);
        const result = await assessLocalSEO(url, { businessName: options.businessName });
        process.exitCode = await writeAssessmentOutput(result, options);
      } catch (error) {
        console.error(`Error: ${formatErrorMessage(error)}`);
        process.exitCode = 1;
      }
    },
  );

await program.parseAsync();
