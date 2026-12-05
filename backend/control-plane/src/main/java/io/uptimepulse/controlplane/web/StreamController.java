package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.SseHubService;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/v1/stream")
@Tag(name = "Real-Time SSE Stream")
public class StreamController {

    private final SseHubService sseHubService;

    public StreamController(SseHubService sseHubService) {
        this.sseHubService = sseHubService;
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamWorkspaceEvents(@AuthenticationPrincipal WorkspacePrincipal principal) {
        return sseHubService.subscribeWorkspace(principal.workspaceId());
    }
}
