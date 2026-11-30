import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { DragDropContext, Droppable, Draggable, type DropResult, type DraggableProvided, type DraggableStateSnapshot } from "@hello-pangea/dnd";
import { CompanyDrawer } from "@/components/CompanyDrawer";
import {
  useCompanies,
  updateStatus,
  STATUS_META,
  PIPELINE_ORDER,
  type Company,
  type Status,
} from "@/lib/companies";
import { KanbanSkeleton } from "@/components/PageSkeletons";

export const Route = createFileRoute("/_app/kanban")({ component: PipelinePage });

function PortalCard({
  provided,
  snapshot,
  children,
}: {
  provided: DraggableProvided;
  snapshot: DraggableStateSnapshot;
  children: React.ReactNode;
}) {
  const el = (
    <div
      ref={provided.innerRef as any}
      {...(provided.draggableProps as any)}
      {...(provided.dragHandleProps as any)}
      style={{
        ...(provided.draggableProps as any).style,
        ...(snapshot.isDragging ? { pointerEvents: "none" } : {}),
      }}
    >
      {children}
    </div>
  );
  if (snapshot.isDragging) return createPortal(el, document.body);
  return el;
}

function PipelinePage() {
  const { companies, loading, upsertCompany, removeCompanies } = useCompanies();
  const [selected, setSelected] = useState<Company | null>(null);

  const columns = useMemo(() =>
    PIPELINE_ORDER.map((status) => ({
      status,
      meta: STATUS_META[status],
      // Newest first — so a just-added card appears at the top
      items: companies
        .filter((c) => c.status === status && !c.custom_status_id)
        .sort((a, b) => new Date(b.status_changed_at ?? b.created_at).getTime() - new Date(a.status_changed_at ?? a.created_at).getTime()),
    })),
  [companies]);

  if (loading) return <KanbanSkeleton />;

  async function onDragEnd(r: DropResult) {
    if (!r.destination) return;
    const newStatus = r.destination.droppableId as Status;
    const company = companies.find((c) => c.id === r.draggableId);
    if (!company || company.status === newStatus) return;
    upsertCompany({ ...company, status: newStatus, status_changed_at: new Date().toISOString() });
    updateStatus(r.draggableId, newStatus).then(({ data }) => {
      if (data) upsertCompany(data as Company);
    });
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-8 pt-8 pb-5 shrink-0">
        <h1 className="font-display text-3xl tracking-wide">Pipeline</h1>
        <p className="text-sm text-muted-foreground mt-1">Drag cards between stages to update status</p>
      </div>

      <DragDropContext onDragEnd={onDragEnd}>
        <div className="flex-1 overflow-x-auto px-8 pb-8 min-h-0">
          <div
            className="grid gap-3 h-full"
            style={{ gridTemplateColumns: `repeat(${PIPELINE_ORDER.length}, minmax(210px, 1fr))` }}
          >
            {columns.map(({ status, meta, items }) => (
              <Droppable droppableId={status} key={status}>
                {(provided, snap) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className="flex flex-col rounded-xl transition-colors"
                    style={{
                      backgroundColor: snap.isDraggingOver
                        ? `color-mix(in oklab, ${meta.accent} 18%, white)`
                        : `color-mix(in oklab, ${meta.accent} 10%, white)`,
                    }}
                  >
                    {/* Column header */}
                    <div className="px-3 pt-3 pb-2 flex items-center justify-between shrink-0">
                      <div className="flex items-center gap-2">
                        <span className={`size-2 rounded-full ${meta.dot}`} />
                        <span className="text-[13px] font-semibold text-foreground">{meta.label}</span>
                      </div>
                      <span className="text-xs font-medium text-muted-foreground tabular-nums">
                        {items.length}
                      </span>
                    </div>

                    {/* Cards */}
                    <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2 min-h-[80px]">
                      {items.map((c, idx) => (
                        <Draggable draggableId={c.id} index={idx} key={c.id}>
                          {(p, s) => (
                            <PortalCard provided={p} snapshot={s}>
                              <div
                                onClick={() => setSelected(c)}
                                className={`rounded-xl border p-3.5 cursor-pointer select-none transition-all hover:shadow-sm ${
                                  s.isDragging ? "shadow-lg rotate-1 opacity-90" : ""
                                }`}
                                style={{
                                  backgroundColor: "white",
                                  borderColor: `color-mix(in oklab, ${meta.accent} 20%, #e5e7eb)`,
                                }}
                              >
                                <div className="font-semibold text-[13px] leading-snug text-foreground">{c.name}</div>
                                {c.address && (
                                  <div className="text-xs text-muted-foreground mt-1 truncate">
                                    {c.address.split(",")[0].trim()}
                                  </div>
                                )}
                                <div className="mt-3 flex items-center justify-between">
                                  <span className="text-[11px] text-muted-foreground">
                                    {c.fleet_size ? `${c.fleet_size} fordon` : "—"}
                                  </span>
                                  {c.status_changed_at && (
                                    <span className="text-[11px] text-muted-foreground/50 tabular-nums">
                                      {new Date(c.status_changed_at).toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </PortalCard>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  </div>
                )}
              </Droppable>
            ))}
          </div>
        </div>
      </DragDropContext>

      {selected && (
        <CompanyDrawer
          company={companies.find((c) => c.id === selected.id) ?? selected}
          onClose={() => setSelected(null)}
          onCompanyChange={(c) => { upsertCompany(c); setSelected(c); }}
          onCompanyDeleted={(id) => removeCompanies([id])}
        />
      )}
    </div>
  );
}
