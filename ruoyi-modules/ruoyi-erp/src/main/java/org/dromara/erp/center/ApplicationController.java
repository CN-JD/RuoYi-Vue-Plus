package org.dromara.erp.center;

import cn.dev33.satoken.annotation.SaCheckPermission;
import cn.dev33.satoken.stp.StpUtil;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.dromara.common.core.domain.R;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/biz/apps")
@RequiredArgsConstructor
@SaCheckPermission("biz:apps:list")
public class ApplicationController {
    private final ApplicationService apps;
    private final RequestService requests;
    private final NativeApplications extensions;
    private final DraftProposal proposals;

    @GetMapping
    public R<List<ApplicationService.App>> list() {
        return R.ok(apps.list(StpUtil.hasPermission("biz:apps:manage")));
    }

    @PostMapping("/register")
    @SaCheckPermission("biz:apps:manage")
    public R<Void> register() {
        apps.registerNative();
        return R.ok();
    }

    public record Create(String title) {}

    @PostMapping
    @SaCheckPermission("biz:apps:manage")
    public R<String> create(@RequestBody Create body) {
        return R.ok("创建成功",apps.create(body.title()));
    }

    @GetMapping("/{code}/editor")
    @SaCheckPermission("biz:apps:manage")
    public R<ApplicationService.Editor> editor(@PathVariable String code) {
        return R.ok(apps.editor(code));
    }

    @GetMapping("/{code}/layout")
    public R<NativeApplications.Layout> layout(@PathVariable String code,@RequestParam(required=false) Long document) {
        StpUtil.checkPermission("erp:"+code+":list");
        return R.ok(extensions.layout(code,document));
    }

    @GetMapping("/trial/applicants")
    @SaCheckPermission("biz:apps:manage")
    public R<List<org.dromara.system.api.ApproverDirectory.Person>> applicants() {
        return R.ok(requests.applicants());
    }

    @PostMapping("/{code}/trial")
    @SaCheckPermission("biz:apps:manage")
    public R<RequestService.Preview> trial(@PathVariable String code,@RequestBody RequestService.Sample sample) {
        return R.ok(requests.trial(code,sample));
    }

    @PostMapping("/{code}/proposal")
    @SaCheckPermission("biz:apps:manage")
    public R<List<AppDefinition.Field>> propose(@PathVariable String code,@RequestBody DraftProposal.Input input) {
        return R.ok(proposals.suggest(code,input));
    }

    @PostMapping("/{code}/review")
    @SaCheckPermission("biz:apps:manage")
    public R<String> review(@PathVariable String code,@RequestBody ApplicationService.Edit edit) {
        return R.ok("请核对发布内容",apps.review(code,edit));
    }

    @PutMapping("/{code}")
    @SaCheckPermission("biz:apps:manage")
    public R<Void> save(@PathVariable String code,@RequestParam boolean publish,@RequestBody ApplicationService.Edit edit,
                        @RequestHeader(value="X-Release-Confirmation",required=false) String confirmation) {
        apps.save(code,edit,publish,confirmation);
        return R.ok();
    }

    @PostMapping("/{code}/activate/{version}")
    @SaCheckPermission("biz:apps:manage")
    public R<Void> activate(@PathVariable String code,@PathVariable int version,@RequestParam int revision) {
        apps.rollback(code,revision,version);
        return R.ok();
    }

    @GetMapping("/requests")
    public R<List<RequestService.Row>> requests() { return R.ok(requests.list()); }

    @GetMapping("/requests/{id}")
    public R<RequestService.Detail> request(@PathVariable long id) {
        return R.ok(requests.detail(id,StpUtil.hasPermission("biz:apps:review")));
    }

    @GetMapping("/requests/{id}/live")
    public R<RequestService.Detail> live(@PathVariable long id,@RequestParam int revision,
                                        @RequestParam(required=false) String node,@RequestParam boolean handling) {
        if(handling) StpUtil.checkPermission("biz:apps:review");
        return R.ok(requests.live(id,revision,node,handling));
    }

    @GetMapping("/task/{task}")
    public R<RequestService.Detail> task(@PathVariable long task,@RequestParam boolean history) {
        return R.ok(requests.task(task,history,StpUtil.hasPermission("biz:apps:review")));
    }

    @PostMapping("/requests")
    @SaCheckPermission("biz:apps:apply")
    public R<Long> submit(@RequestBody RequestService.Form form,@RequestHeader("Idempotency-Key") String key) {
        return R.ok(requests.submit(form,key));
    }

    @PostMapping("/requests/{id}/decision")
    @SaCheckPermission("biz:apps:review")
    public R<Void> decide(@PathVariable long id,@RequestBody RequestService.Decision cmd) {
        requests.decide(id,cmd);
        return R.ok();
    }
}
