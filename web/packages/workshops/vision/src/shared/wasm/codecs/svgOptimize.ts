import { optimize, type PluginConfig } from 'svgo/browser';
import type { SvgOptimizeOptions, SvgOptimizeResult } from './types';

export function optimizeSvgCode(
  svgSource: string,
  options: SvgOptimizeOptions = {}
): SvgOptimizeResult {
  const encoder = new TextEncoder();
  const originalBytes = encoder.encode(svgSource).byteLength;

  const plugins: PluginConfig[] = [
    {
      name: 'preset-default',
      params: {
        overrides: {
          ...(options.removeComments === false ? { removeComments: false } : {}),
          ...(options.removeMetadata === false ? { removeMetadata: false } : {}),
          ...(options.cleanupIds === false ? { cleanupIds: false } : {}),
        },
      },
    },
  ];
  if (options.keepViewBox === false) {
    plugins.push('removeViewBox' as PluginConfig);
  }

  const output = optimize(svgSource, {
    multipass: options.multipass ?? true,
    plugins,
  });

  const optimizedBytes = encoder.encode(output.data).byteLength;
  const savedPercent =
    originalBytes > 0
      ? Number((((originalBytes - optimizedBytes) / originalBytes) * 100).toFixed(1))
      : 0;

  return {
    svg: output.data,
    originalBytes,
    optimizedBytes,
    savedPercent,
  };
}
