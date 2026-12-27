'use client';

import type { ColumnFiltersState, SortingState, ColumnVisibilityState } from '@tanstack/react-table';
import {
	getCoreRowModel,
	getFilteredRowModel,
	getSortedRowModel,
	legacyCreateColumnHelper as createColumnHelper,
	useLegacyTable as useReactTable
} from '@tanstack/react-table/legacy';
import { useState, type PropsWithChildren } from 'react';
import { DataTable } from '../DataTable';
import type { TagWithCount } from '@/types';
import { Button } from '@/components/ui/button';
import { DeleteTagButton } from './DeleteTagButton';
import { ArrowUpDown } from 'lucide-react';
import Link from 'next/link';

const columnHelper = createColumnHelper<TagWithCount>();
const columns = columnHelper.columns([
	columnHelper.accessor(row => row.name, {
		id: 'name',
		header: ({ column }) => {
			return (
				<Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}>
					Name
					<ArrowUpDown className="ml-2 h-4 w-4" />
				</Button>
			);
		},
		cell(props) {
			return (
				<Link href={`/dashboard/tags/${props.row.original.uuid}`} className="link">
					{props.row.original.name}
				</Link>
			);
		}
	}),
	columnHelper.accessor(row => row._count.files, {
		id: 'files',
		header: ({ column }) => {
			return (
				<Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}>
					Files
					<ArrowUpDown className="ml-2 h-4 w-4" />
				</Button>
			);
		}
	}),
	columnHelper.accessor(row => row.parents ?? [], {
		id: 'parents',
		header: 'Parents',
		cell: props => (
			<span className="text-xs text-muted-foreground">
				{(props.getValue() ?? []).map(parent => parent.name).join(', ')}
			</span>
		)
	}),
	columnHelper.display({
		id: 'actions',
		header: '',
		cell: props => (
			<div className="flex justify-end">
				<DeleteTagButton uuid={props.row.original.uuid} />
			</div>
		)
	})
]);

export const TagsTable = ({ data = [] }: PropsWithChildren<{ readonly data?: any | undefined }>) => {
	const [sorting, setSorting] = useState<SortingState>([]);
	const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
	const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
	const table = useReactTable({
		data,
		columns,
		getCoreRowModel: getCoreRowModel(),
		onSortingChange: setSorting,
		getSortedRowModel: getSortedRowModel(),
		onColumnFiltersChange: setColumnFilters,
		getFilteredRowModel: getFilteredRowModel(),
		onColumnVisibilityChange: setColumnVisibility,
		state: {
			sorting,
			columnFilters,
			columnVisibility
		}
	});

	return <DataTable table={table} />;
};
