import { NextResponse } from "next/server";
import { privateJson } from "@/lib/api-response";
import { requireAdminSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { promQuery } from "@/lib/grafana";

// Database instances reporting to Prometheus (Postgres and MySQL), for the "register database"
// form. The admin picks one instead of typing exporter labels; the instance id (e.g. "16-main")
// still has to be typed, since exporters don't report it, but engine, version and port are hints.
export async function GET(): Promise<Response> {
  const session = await requireAdminSession();
  if (session instanceof NextResponse) return session;

  const [instances, mysqlInstances, replicas] = await Promise.all([
    promQuery("max by (server, instance, exported_server, short_version) (pg_static)"),
    promQuery("max by (server, instance, version) (mysql_version_info)"),
    promQuery("max by (server, instance) (pg_replication_lag_is_replica)"),
  ]);
  const isReplica = new Set(replicas.filter((sample) => sample.value[1] === "1").map((sample) => `${sample.metric.server}/${sample.metric.instance}`));
  const registered = new Map(
    (db.prepare(`SELECT d.server, d.exporter_instance, t.name FROM tenant_database d JOIN tenant t ON t.id = d.tenant_id`).all() as {
      server: string;
      exporter_instance: string;
      name: string;
    }[]).map((row) => [`${row.server}/${row.exporter_instance}`, row.name]),
  );

  const postgres = instances
    .filter((sample) => sample.metric.server && sample.metric.instance)
    .map((sample) => {
      const key = `${sample.metric.server}/${sample.metric.instance}`;
      return {
        engine: "postgresql" as const,
        server: sample.metric.server,
        instance: sample.metric.instance,
        version: sample.metric.short_version?.replace(/\.0$/, "") ?? null,
        port: sample.metric.exported_server?.split(":")[1] ?? null,
        isReplica: isReplica.has(key),
        registeredTo: registered.get(key) ?? null,
      };
    });
  const mysql = mysqlInstances
    .filter((sample) => sample.metric.server && sample.metric.instance)
    .map((sample) => ({
      engine: "mysql" as const,
      server: sample.metric.server,
      instance: sample.metric.instance,
      version: sample.metric.version?.split("-")[0] ?? null,
      port: null,
      isReplica: false,
      registeredTo: registered.get(`${sample.metric.server}/${sample.metric.instance}`) ?? null,
    }));

  const list = [...postgres, ...mysql]
    .sort((left, right) => `${left.server}/${left.instance}`.localeCompare(`${right.server}/${right.instance}`));

  return privateJson({ instances: list });
}
