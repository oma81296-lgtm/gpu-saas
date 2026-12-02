import type {
  BackupDoc,
  CuratedTemplateDoc,
  PodDoc,
  VolumeDoc,
} from "./appwrite/config";

export type PublicPodDoc = Omit<
  PodDoc,
  "lium_pod_id" | "wholesale_rate_hr_micro_usd"
>;

export type PublicVolumeDoc = Omit<VolumeDoc, "lium_volume_id">;

export type PublicBackupDoc = Omit<
  BackupDoc,
  "lium_pod_id" | "lium_backup_log_id"
>;

export type PublicCuratedTemplateDoc = Omit<
  CuratedTemplateDoc,
  "lium_template_id"
>;

export function toPublicPod<T extends PodDoc>(
  pod: T
): Omit<T, "lium_pod_id" | "wholesale_rate_hr_micro_usd"> {
  const {
    lium_pod_id: _liumPodId,
    wholesale_rate_hr_micro_usd: _wholesaleRate,
    ...rest
  } = pod;
  void _liumPodId;
  void _wholesaleRate;
  return rest;
}

export function toPublicVolume<T extends VolumeDoc>(
  vol: T
): Omit<T, "lium_volume_id"> {
  const { lium_volume_id: _liumVolumeId, ...rest } = vol;
  void _liumVolumeId;
  return rest;
}

export function toPublicBackup<T extends BackupDoc>(
  backup: T
): Omit<T, "lium_pod_id" | "lium_backup_log_id"> {
  const {
    lium_pod_id: _liumPodId,
    lium_backup_log_id: _liumBackupLogId,
    ...rest
  } = backup;
  void _liumPodId;
  void _liumBackupLogId;
  return rest;
}

export function toPublicCuratedTemplate<T extends CuratedTemplateDoc>(
  tpl: T
): Omit<T, "lium_template_id"> {
  const { lium_template_id: _liumTemplateId, ...rest } = tpl;
  void _liumTemplateId;
  return {
    ...rest,
    docker_image:
      rest.docker_image && /lium/i.test(rest.docker_image)
        ? null
        : rest.docker_image,
  };
}
