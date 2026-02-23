import {
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import type { ColumnDef, RowData } from '@tanstack/react-table'

type ColumnMeta = {
  headerClassName?: string
  cellClassName?: string
}

export type TerminalTableProps<TData extends RowData> = {
  data: Array<TData>
  columns: Array<ColumnDef<TData, unknown>>
  getRowId?: (row: TData, index: number) => string
}

function readColumnMeta(meta: unknown): ColumnMeta {
  if (!meta || typeof meta !== 'object') return {}
  return meta as ColumnMeta
}

export function TerminalTable<TData extends RowData>({
  data,
  columns,
  getRowId,
}: TerminalTableProps<TData>) {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: getRowId ? (row, index) => getRowId(row, index) : undefined,
  })

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-t10">
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr
              key={headerGroup.id}
              className="border-b border-[#c6d6e8] bg-[#edf5fa]"
            >
              {headerGroup.headers.map((header) => {
                const meta = readColumnMeta(header.column.columnDef.meta)
                return (
                  <th
                    key={header.id}
                    className={
                      meta.headerClassName ??
                      'py-2 pr-4 text-t9 font-semibold tracking-wide text-[#002241]'
                    }
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className="border-b border-[#e1e9f2]">
              {row.getVisibleCells().map((cell) => {
                const meta = readColumnMeta(cell.column.columnDef.meta)
                return (
                  <td
                    key={cell.id}
                    className={meta.cellClassName ?? 'py-2 pr-4'}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
