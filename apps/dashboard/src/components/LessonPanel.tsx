import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useNavigate } from "react-router"

import { api, type Lesson } from "../lib/api"
import { clock, length } from "../lib/time"
import { LessonForm, type LessonPatch } from "./LessonForm"
import { NotesView } from "./NotesView"
import { QuizPanel } from "./QuizPanel"
import { Badge, Button, Notice } from "./ui"

/** The selected lesson: its exact slice of the video, its notes, and editing. */
export function LessonPanel({ courseId, lesson, videoTitle, videoSeconds }: { courseId: string; lesson: Lesson; videoTitle: string; videoSeconds: number }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)

  const save = useMutation({
    mutationFn: (patch: LessonPatch) => api.patch(`/admin/courses/${courseId}/lessons/${lesson._id}`, patch),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["course", courseId] })
      setEditing(false)
    },
  })
  const rewrite = useMutation({
    mutationFn: () => api.post(`/admin/courses/${courseId}/lessons/${lesson._id}/rewrite`),
    onSuccess: () => navigate(`/courses/${courseId}/build`),
  })

  const embed = `https://www.youtube-nocookie.com/embed/${lesson.videoId}?start=${lesson.startSeconds}&end=${lesson.endSeconds}&rel=0&modestbranding=1`
  const metadataOnly = lesson.sourceQuality === "metadata-only"

  return (
    <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
      <div className="aspect-video bg-ink">
        <iframe
          key={`${lesson._id}-${lesson.startSeconds}-${lesson.endSeconds}`}
          src={embed}
          title={`Lesson ${lesson.position}: ${lesson.title}`}
          className="size-full"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
      <div className="p-5 sm:p-6">
        <p className="tabular text-sm text-muted">
          Lesson {lesson.position}, {clock(lesson.startSeconds)} – {clock(lesson.endSeconds)} ({length(lesson.endSeconds - lesson.startSeconds)}) of “{videoTitle}”
        </p>

        {editing ? (
          <div className="mt-4">
            <LessonForm lesson={lesson} videoSeconds={videoSeconds} saving={save.isPending} error={save.error?.message} onSave={(p) => save.mutate(p)} onCancel={() => setEditing(false)} />
          </div>
        ) : (
          <>
            <h3 className="mt-1 text-2xl font-bold text-balance">{lesson.title}</h3>
            {lesson.summary && <p className="mt-2 text-muted">{lesson.summary}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button onClick={() => setEditing(true)}>Edit lesson</Button>
              {!metadataOnly && (
                <Button busy={rewrite.isPending} onClick={() => rewrite.mutate()}>
                  {lesson.notesStatus === "written" ? "Write notes again" : "Write notes"}
                </Button>
              )}
              {metadataOnly && <Badge tone="warn">No captions</Badge>}
            </div>
            {rewrite.error && <div className="mt-3"><Notice tone="bad">{rewrite.error.message}</Notice></div>}

            <div className="mt-6 border-t border-line pt-6">
              {lesson.notes && lesson.notesStatus === "written" ? (
                <NotesView notes={lesson.notes} />
              ) : metadataOnly ? (
                <p className="text-muted">This video has no captions, so this lesson follows its chapters and has no notes. Upload captions for the video and rebuild to get notes, or write them by hand.</p>
              ) : lesson.notesStatus === "skipped" ? (
                <p className="text-muted">There's almost no speech in this part of the video (music, silence or missing captions), so no notes were written. Check the video, then write notes by hand if it needs them.</p>
              ) : lesson.notesStatus === "failed" ? (
                <Notice tone="bad" title="Notes weren't written">The AI failed on this lesson. Write the notes again, or by hand.</Notice>
              ) : (
                <p className="text-muted">Notes haven't been written yet.</p>
              )}
            </div>
            <QuizPanel courseId={courseId} lesson={lesson} />
          </>
        )}
      </div>
    </div>
  )
}
