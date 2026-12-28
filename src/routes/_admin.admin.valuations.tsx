import { createFileRoute } from "@tanstack/react-router";
import { Valuations } from "@/components/valuations/Valuations";

export const Route = createFileRoute("/_admin/admin/valuations")({ component: Valuations });
