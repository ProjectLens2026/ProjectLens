import type { Data, Settings } from './filtersModel'
export function tracePaths(
  data: Data,
  options: Pick<Settings, 'mode' | 'scope' | 'target' | 'dir' | 'cap' | 'query'>,
): {
  paths: { ids: string[]; name: string; tf: number | null; n?: number | null; direction?: string }[]
  notice: string
  method: string
  limited: boolean
}
