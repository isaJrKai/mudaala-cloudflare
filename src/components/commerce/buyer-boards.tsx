'use client'

import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderPlus, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { apiFetch } from '@/lib/client'
import type { Listing, ListingDetail, ListingShopOwner } from '@/lib/client'
import { ListingBlock, HeartButton } from './listing-card'
import { copy } from '@/lib/copy'

type BuyerBoard = {
  id: string
  name: string
  listingIds: string[]
  itemCount: number
  createdAt: string
  updatedAt: string
}

type BoardListResponse = { boards: BuyerBoard[] }

type Props = {
  items: ListingDetail[]
  onOpen: (id: string) => void
  onOpenShop: (shopId: string) => void
  onAdd: (listing: Listing & { user?: ListingShopOwner }) => boolean | void
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function BuyerBoards({ items, onOpen, onOpenShop, onAdd }: Props) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const [dialogMode, setDialogMode] = useState<'create' | 'rename' | null>(null)
  const [boardName, setBoardName] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)

  const boardsQuery = useQuery({
    queryKey: ['buyer-boards'],
    queryFn: () => apiFetch<BoardListResponse>('/api/boards'),
    staleTime: 15_000,
    retry: false,
  })
  const boards = boardsQuery.data?.boards ?? []
  const selectedBoard = boards.find((board) => board.id === selectedBoardId) ?? null

  const refreshBoards = () => queryClient.invalidateQueries({ queryKey: ['buyer-boards'] })

  const createBoard = useMutation({
    mutationFn: (name: string) => apiFetch<{ board: BuyerBoard }>('/api/boards', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
    onSuccess: async ({ board }) => {
      await refreshBoards()
      setSelectedBoardId(board.id)
      setDialogMode(null)
      setBoardName('')
      toast({ title: 'Board created' })
    },
    onError: (error) => toast({ title: 'Could not create board', description: errorMessage(error, 'Please try again.'), variant: 'destructive' }),
  })

  const renameBoard = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => apiFetch<{ board: BuyerBoard }>(`/api/boards/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
    onSuccess: async () => {
      await refreshBoards()
      setDialogMode(null)
      setBoardName('')
      toast({ title: 'Board renamed' })
    },
    onError: (error) => toast({ title: 'Could not rename board', description: errorMessage(error, 'Please try again.'), variant: 'destructive' }),
  })

  const deleteBoard = useMutation({
    mutationFn: (id: string) => apiFetch<{ deleted: boolean }>(`/api/boards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await refreshBoards()
      setSelectedBoardId(null)
      setDeleteOpen(false)
      toast({ title: 'Board deleted' })
    },
    onError: (error) => toast({ title: 'Could not delete board', description: errorMessage(error, 'Please try again.'), variant: 'destructive' }),
  })

  const addToBoard = useMutation({
    mutationFn: ({ boardId, listingId }: { boardId: string; listingId: string }) => apiFetch<{ added: boolean }>(
      `/api/boards/${encodeURIComponent(boardId)}/items`,
      { method: 'POST', body: JSON.stringify({ listingId }) },
    ),
    onSuccess: async (_result, variables) => {
      await refreshBoards()
      const board = boards.find((item) => item.id === variables.boardId)
      toast({ title: board ? `Added to ${board.name}` : 'Added to board' })
    },
    onError: (error) => toast({ title: 'Could not add product', description: errorMessage(error, 'Save the product first, then try again.'), variant: 'destructive' }),
  })

  const removeFromBoard = useMutation({
    mutationFn: ({ boardId, listingId }: { boardId: string; listingId: string }) => apiFetch<{ removed: boolean }>(
      `/api/boards/${encodeURIComponent(boardId)}/items`,
      { method: 'DELETE', body: JSON.stringify({ listingId }) },
    ),
    onSuccess: refreshBoards,
    onError: (error) => toast({ title: 'Could not remove product', description: errorMessage(error, 'Please try again.'), variant: 'destructive' }),
  })

  const visibleItems = selectedBoard
    ? items.filter((listing) => selectedBoard.listingIds.includes(listing.id))
    : items
  const available = visibleItems.filter((listing) => listing.status === 'ACTIVE')
  const unavailable = visibleItems.filter((listing) => listing.status !== 'ACTIVE')

  function openCreate() {
    setBoardName('')
    setDialogMode('create')
  }

  function openRename() {
    if (!selectedBoard) return
    setBoardName(selectedBoard.name)
    setDialogMode('rename')
  }

  function saveBoardName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = boardName.trim()
    if (!name) return
    if (dialogMode === 'create') createBoard.mutate(name)
    else if (dialogMode === 'rename' && selectedBoard) renameBoard.mutate({ id: selectedBoard.id, name })
  }

  function boardAction(listingId: string) {
    if (selectedBoard) {
      return (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-xs text-muted-foreground"
          disabled={removeFromBoard.isPending}
          onClick={() => removeFromBoard.mutate({ boardId: selectedBoard.id, listingId })}
        >
          Remove from board
        </Button>
      )
    }
    const availableBoards = boards.filter((board) => !board.listingIds.includes(listingId))
    if (availableBoards.length === 0) return boards.length > 0 ? <span className="px-1 text-[11px] text-muted-foreground">In your boards</span> : null
    return (
      <Select onValueChange={(boardId) => addToBoard.mutate({ boardId, listingId })}>
        <SelectTrigger size="sm" className="h-8 w-[142px] text-xs" aria-label="Add saved product to a board">
          <SelectValue placeholder="Add to board" />
        </SelectTrigger>
        <SelectContent>
          {availableBoards.map((board) => <SelectItem key={board.id} value={board.id}>{board.name}</SelectItem>)}
        </SelectContent>
      </Select>
    )
  }

  if (boardsQuery.isLoading) {
    return <div className="space-y-3"><p className="text-sm text-muted-foreground" role="status">{copy.browse.lovedShelfCount(items.length, true)}</p><p className="text-xs text-muted-foreground">Loading your private boards…</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">{items.filter((item) => item.status === 'ACTIVE').map((listing) => <ListingBlock key={listing.id} listing={listing} onOpen={onOpen} onOpenShop={onOpenShop} onAdd={onAdd} />)}</div></div>
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground" role="status">
        {copy.browse.lovedShelfCount(items.length, true)} · Your boards are private to your account.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" aria-label="Saved product boards">
          <Button
            type="button"
            size="sm"
            variant={selectedBoard ? 'outline' : 'default'}
            aria-pressed={!selectedBoard}
            onClick={() => setSelectedBoardId(null)}
          >
            All loved <span className="ml-1 tabular-nums opacity-75">{items.length}</span>
          </Button>
          {boards.map((board) => (
            <Button
              key={board.id}
              type="button"
              size="sm"
              variant={selectedBoard?.id === board.id ? 'default' : 'outline'}
              aria-pressed={selectedBoard?.id === board.id}
              onClick={() => setSelectedBoardId(board.id)}
            >
              {board.name} <span className="ml-1 tabular-nums opacity-75">{board.itemCount}</span>
            </Button>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={openCreate} disabled={boards.length >= 12}>
          <FolderPlus className="size-4" aria-hidden />
          New board
        </Button>
      </div>

      {boardsQuery.isError ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" role="status">
          Boards could not be refreshed.
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => boardsQuery.refetch()}>Try again</Button>
        </div>
      ) : null}

      {selectedBoard ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
          <p className="min-w-0 truncate text-sm font-medium">{selectedBoard.name}</p>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={openRename}>
              <Pencil className="size-3.5" aria-hidden /> Rename
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="size-3.5" aria-hidden /> Delete
            </Button>
          </div>
        </div>
      ) : null}

      {!selectedBoard && items.length === 0 ? (
        <p className="rounded-md border px-4 py-5 text-center text-sm text-muted-foreground">
          No loved products yet. Save products while browsing, then organise them into boards here.
        </p>
      ) : null}

      {available.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          {available.map((listing) => (
            <div key={listing.id} className="min-w-0">
              <ListingBlock listing={listing} onOpen={onOpen} onOpenShop={onOpenShop} onAdd={onAdd} />
              <div className="flex justify-end pt-1">{boardAction(listing.id)}</div>
            </div>
          ))}
        </div>
      ) : selectedBoard && unavailable.length === 0 ? (
        <div className="rounded-md border px-4 py-6 text-center">
          <p className="text-sm font-medium">This board is empty</p>
          <p className="mt-1 text-xs text-muted-foreground">Return to All loved and add saved products to this board.</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setSelectedBoardId(null)}>All loved</Button>
        </div>
      ) : null}

      {unavailable.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3">
          <p className="text-xs font-medium text-amber-800">
            {unavailable.length === 1 ? copy.browse.lovedUnavailable(1) : copy.browse.lovedUnavailable(unavailable.length)}
          </p>
          <ul className="mt-1.5 space-y-1">
            {unavailable.map((listing) => (
              <li key={listing.id} className="flex flex-wrap items-center gap-2 text-sm">
                <button type="button" onClick={() => onOpen(listing.id)} className="min-w-0 flex-1 truncate text-left hover:underline">{listing.title}</button>
                <HeartButton listingId={listing.id} title={listing.title} className="size-7 shrink-0 border-0 bg-transparent hover:bg-transparent" />
                {boardAction(listing.id)}
                <span className="shrink-0 text-xs text-amber-800">{copy.browse.lovedForget}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Dialog open={dialogMode !== null} onOpenChange={(open) => { if (!open) setDialogMode(null) }}>
        <DialogContent>
          <form onSubmit={saveBoardName} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{dialogMode === 'rename' ? 'Rename board' : 'Create a board'}</DialogTitle>
              <DialogDescription>Boards are private. Add products from your Loved list and organise them into collections.</DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              value={boardName}
              onChange={(event) => setBoardName(event.target.value)}
              maxLength={48}
              placeholder="e.g. Gifts, Home ideas, Workwear"
              aria-label="Board name"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogMode(null)}>Cancel</Button>
              <Button type="submit" disabled={!boardName.trim() || createBoard.isPending || renameBoard.isPending}>
                {dialogMode === 'rename' ? 'Save name' : 'Create board'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this board?</DialogTitle>
            <DialogDescription>The board and its groupings will be removed. Your Loved products will remain saved.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={!selectedBoard || deleteBoard.isPending} onClick={() => selectedBoard && deleteBoard.mutate(selectedBoard.id)}>Delete board</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
