#!/usr/bin/env bun
import { program } from 'commander';
import { assessWebDesign } from './index.js';
import { formatOutput } from '@hustlelaunch/assessor-shared';

program
  .name('webdesign-assessor')
  .description('Assess web design and UX of a website')
  .version('1.0.0')
  .argument('<url>', 'URL or domain to assess')
  .option('-f, --format <format>', 'Output format (json|pretty)', 'json')
  .option('-o, --output <file>', 'Write output to file')
  .action(async (url: string, options: { format: 'json' | 'pretty'; output?: string }) => {
    try {
      const result = await assessWebDesign(url);
      const output = formatOutput(result, options.format);
      
      if (options.output) {
        await Bun.write(options.output, output);
        console.error(`Results written to ${options.output}`);
      } else {
        console.log(output);
      }
      
      process.exit(result.score >= 60 ? 0 : 1);
    } catch (error) {
      console.error('Error:', error);
      process.exit(1);
    }
  });

program.parse();
