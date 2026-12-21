package org.dromara.erp.requisition;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.requisition.domain.*;
import org.dromara.erp.requisition.domain.bo.*;
import org.dromara.erp.requisition.domain.vo.*;
import org.dromara.erp.requisition.mapper.*;
import org.dromara.erp.requisition.service.IRequisitionService;
import org.dromara.erp.requisition.service.impl.RequisitionServiceImpl;
import org.dromara.erp.requisition.service.impl.OfficeSupplyCatalog;
import org.dromara.system.api.CategoryLookup;
import org.dromara.erp.requisition.service.impl.RequisitionPreviewServiceImpl;
import org.dromara.erp.requisition.domain.bo.RequisitionPreviewBo.Draft;
import org.dromara.ai.api.StructuredExtractionService.Span;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.erp.support.ApprovalPolicy;
import org.dromara.erp.requisition.service.RequisitionWorkflow;
import org.dromara.workflow.api.DocumentApproval;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import static org.mockito.Mockito.*;
import org.dromara.system.support.FeatureDatabaseTest;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.IntFunction;
import javax.sql.DataSource;

import static org.dromara.erp.requisition.domain.RequisitionAction.*;
import static org.junit.jupiter.api.Assertions.*;

class RequisitionTest extends FeatureDatabaseTest {
    private final Operator owner = new Operator(21, 1, "owner", false, Set.of("add","edit","submit","withdraw","void","approve","history"));
    private final Operator manager = new Operator(22, 1, "manager", false, Set.of("approve","reject"));
    private IRequisitionService service;

    @Test
    void taskPermissionsVersionAndReadOnlyAreIndependent() {
        var engine = mock(DocumentApproval.class);
        var policy = policy(engine);
        var binding = policy.bindings().values().iterator().next();
        when(engine.resolve("requisition", 7, true, 21)).thenReturn(
            new DocumentApproval.Ticket(31, binding.version(), binding.reviewNode()));
        assertThrows(ServiceException.class, () -> policy.resolve(7, true, 21, owner::can));
        assertThrows(ServiceException.class, () -> policy.resolve(7, true, 21, "query"::equals));
        verifyNoInteractions(engine);
        var history = policy.resolve(7, true, 21, Set.of("query", "history")::contains);
        history.check(binding.version(), false, List.of());
        assertThrows(ServiceException.class, () -> history.check(binding.version()+1, false, List.of()));
        assertThrows(ServiceException.class, () -> history.check(binding.version(), true, List.of("approve")));
        var pending = new ApprovalPolicy.Task(31, binding.version(), false);
        assertThrows(ServiceException.class, () -> pending.check(binding.version(), false, List.of("approve")));
        assertThrows(ServiceException.class, () -> pending.check(binding.version(), true, List.of()));
    }

    private ApprovalPolicy policy(DocumentApproval engine) {
        var beans = new StaticListableBeanFactory();
        beans.addBean("approval", engine);
        return RequisitionWorkflow.policy(beans.getBeanProvider(DocumentApproval.class));
    }

    @Test
    void onlySubmissionLoadsReviewersAndNeverNominatesApplicant() {
        var engine = mock(DocumentApproval.class);
        var policy = policy(engine);
        var binding = policy.bindings().values().iterator().next();
        policy.progress(binding.version(), 31, "R01", 22, "submit", null, 21, () -> List.of(21L, 22L, 22L));
        verify(engine).execute(new DocumentApproval.Request(binding, 31, "R01", 22,
            DocumentApproval.Operation.SUBMIT, null, Set.of(22L)));
        policy.progress(binding.version(), 31, "R01", 22, "approve", "ok", 21, () -> fail("unexpected lookup"));
        verify(engine).execute(new DocumentApproval.Request(binding, 31, "R01", 22,
            DocumentApproval.Operation.ACCEPT, "ok", Set.of()));
    }

    @Override
    protected void configureFeature(DataSource ds) throws Exception {
        installDocument("requisition");
        context.registerBean(JdbcTemplate.class, () -> new JdbcTemplate(ds));
        context.registerBean(OfficeSupplyCatalog.class, () ->
            org.mockito.Mockito.spy(new OfficeSupplyCatalog(context.getBean(CategoryLookup.class))));
        context.register(RequisitionMapper.class, RequisitionItemMapper.class, DocumentRequests.class, RequisitionServiceImpl.class);
    }

    @BeforeEach
    void prepare() {
        service = context.getBean(IRequisitionService.class);
        jdbc.execute("INSERT INTO sys_user(user_id,user_name,nick_name,status) VALUES(21,'owner','申请','0'),(22,'manager','审批','0')");
        jdbc.execute("INSERT INTO sys_user_group_member VALUES('ERP_APPROVER',21),('ERP_APPROVER',22)");
    }

    private String key() { return UUID.randomUUID().toString(); }

    @Test
    void previewRejectsUnknownFieldsEvenWithLenientMapper() {
        var mapper = tools.jackson.databind.json.JsonMapper.builder()
            .disable(tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
        String input = """
            {"revision":0,"text":"两包纸","base":{"items":[{"itemCode":"P001","quantity":2}]}}
            """;
        assertEquals(1, mapper.readValue(input, RequisitionPreviewBo.class).base().items().size());
        for (String key : List.of("revision","items","itemCode")) {
            String bad = input.replace("\"" + key + "\"","\"id\":1,\"" + key + "\"");
            assertThrows(RuntimeException.class, () -> mapper.readValue(bad, RequisitionPreviewBo.class));
        }
    }

    @Test
    void previewIsReadOnlyAndValidatesEveryChange() {
        var user = new Operator(21,1,"owner",false,Set.of("list","add"));
        var preview = new RequisitionPreviewServiceImpl(service,Optional.empty(),true,"21");
        var empty = new Draft(LocalDate.now(),"",List.of());
        var input = new RequisitionPreviewBo(4,"培训用，领两包A4打印纸和十支黑色签字笔",empty);
        assertThrows(ServiceException.class, () -> preview.preview(owner,input));
        assertFalse(new RequisitionPreviewServiceImpl(service,Optional.empty(),false,"").available(user));
        assertFalse(new RequisitionPreviewServiceImpl(service,Optional.empty(),true,"22").available(user));
        var first = preview.preview(user,input);
        assertEquals("READY",first.status(),first.toString());
        assertEquals("培训用",first.candidate().reason());
        assertEquals(10,first.candidate().items().getLast().quantity().intValueExact());
        var next = preview.preview(user,new RequisitionPreviewBo(5,"笔改成12支，再加三个蓝色文件夹",first.candidate()));
        assertEquals("READY",next.status(),next.toString());
        assertEquals(List.of(2,12,3),next.candidate().items().stream().map(i -> i.quantity().intValueExact()).toList());
        var last = preview.preview(user,new RequisitionPreviewBo(6,"删除文件夹，笔再加2支",next.candidate()));
        assertEquals(List.of(2,14),last.candidate().items().stream().map(i -> i.quantity().intValueExact()).toList());
        for (String text : List.of("一箱纸","红色笔两支","笔三支","自动审批","笔改成0","笔改成1000001","笔改成1.5支","不要两包纸")) {
            var result = preview.preview(user,new RequisitionPreviewBo(7,text,first.candidate()));
            assertEquals("NEEDS_INPUT",result.status(),text);
            assertEquals(first.candidate(),result.candidate(),text);
        }
        var complex = new RequisitionPreviewBo(8,"开会两包纸",empty);
        var assisted = new RequisitionPreviewServiceImpl(service, Optional.of(req ->
            List.of(new Span("REASON","开会"),new Span("ITEM","两包纸"))),true,"");
        assertEquals("READY",assisted.preview(user,complex).status());
        var invalid = new RequisitionPreviewServiceImpl(service, Optional.of(req ->
            List.of(new Span("REASON","开会"),new Span("ITEM","五包纸"))),true,"");
        assertEquals("NEEDS_INPUT",invalid.preview(user,complex).status());
        for (String table : List.of("erp_requisition","erp_requisition_item","erp_document_history","erp_idempotency"))
            assertEquals(0,count(table));
    }
    private RequisitionItemBo row(Long id, String code) { return new RequisitionItemBo(id,code,2); }
    private RequisitionSaveBo form(Integer version, RequisitionItemBo... rows) {
        return new RequisitionSaveBo(LocalDate.of(2026,12,18),"领用",version,List.of(rows));
    }
    private RequisitionResult create(String key) {
        return service.save(owner,key,null,form(null,row(null,"P001"),row(null,"P002")));
    }
    private RequisitionResult act(Operator user, long id, int version, RequisitionAction action) {
        return service.transition(user,key(),id,action,new RequisitionActionBo(version,"意见"));
    }
    private int count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Integer.class);
    }

    @Test
    void deployedModelMatchesDatabaseAndNativeRecords() throws Exception {
        try (var connection = jdbc.getDataSource().getConnection()) {
            ModelAssertions.verify(connection, "requisition", RequisitionStorage.MODEL,
                Map.of("request", RequisitionMapper.Header.class, "line", RequisitionItemVo.class));
        }
    }

    @Test
    void snapshotsSurviveCatalogChangesAndLossOfCategory() {
        long id = create(key()).id();
        var before = service.detail(owner, id);
        var paper = before.items().getFirst();
        assertEquals("A4打印纸", paper.itemName());
        var catalog = context.getBean(OfficeSupplyCatalog.class);
        var replacement = new SupplyVo("P001", "新版纸", "90g", "箱", "OFFICE");
        org.mockito.Mockito.doReturn(List.of(replacement)).when(catalog).available();
        var saved = service.save(owner, key(), id, form(1, new RequisitionItemBo(paper.id(), "P001", 7)));
        var retained = service.detail(owner, id).items().getFirst();
        assertEquals(new RequisitionItemVo(paper.id(), 1, "OFFICE", "P001", "A4打印纸", "80g", "包", 7), retained);
        long another = service.save(owner, key(), null, form(null, row(null, "P001"))).id();
        var fresh = service.detail(owner, another).items().getFirst();
        assertEquals(List.of("新版纸","90g","箱"), List.of(fresh.itemName(),fresh.specification(),fresh.unit()));
        assertNotEquals(paper.id(), fresh.id());
        org.mockito.Mockito.reset(catalog);
        jdbc.update("UPDATE sys_category SET kind='DISABLED' WHERE code='OFFICE'");
        assertTrue(service.supplies().isEmpty());
        var changed = new RequisitionSaveBo(LocalDate.of(2026,12,19), "二次领用", saved.version(),
            List.of(new RequisitionItemBo(paper.id(), "P001", 8)));
        var renamed = new Operator(owner.id(), 2, "renamed", false, Set.of("edit"));
        service.save(renamed, key(), id, changed);
        var after = service.detail(owner, id);
        assertEquals(before.document().applicantName(), after.document().applicantName());
        assertEquals(before.document().deptId(), after.document().deptId());
        assertEquals(before.document().documentNo(), after.document().documentNo());
        assertEquals("二次领用", after.document().reason());
        assertEquals("2026-12-19", after.document().applyDate());
        assertEquals(8, after.items().getFirst().quantity());
        assertEquals("80g", after.items().getFirst().specification());
        assertEquals(3, after.document().version());
        int auditCount = count("sys_data_change");
        assertThrows(ServiceException.class, () -> service.save(owner, key(), id, form(3, row(null, "P001"))));
        assertThrows(ServiceException.class, () -> service.save(owner, key(), id, form(3, row(paper.id(), "P002"))));
        assertEquals(after, service.detail(owner, id));
        assertEquals(4, count("erp_idempotency"));
        assertEquals(4, count("erp_document_history"));
        assertEquals(auditCount, count("sys_data_change"));
    }

    @Test
    void invalidModelInputsCannotCreateRowsThroughService() {
        var invalid = List.of(form(null, new RequisitionItemBo(null,"P001",0)),
            form(null, new RequisitionItemBo(null,"P001",1000001)),
            new RequisitionSaveBo(LocalDate.now()," ",null,List.of(row(null,"P001"))),
            new RequisitionSaveBo(LocalDate.now(),"x".repeat(201),null,List.of(row(null,"P001"))),
            new RequisitionSaveBo(LocalDate.now(),"领用",null,Collections.nCopies(101,row(null,"P001"))));
        for (var input : invalid) assertThrows(ServiceException.class, () -> service.save(owner, key(), null, input));
        for (var table : List.of("erp_requisition","erp_requisition_item","erp_document_history","erp_idempotency","sys_data_change"))
            assertEquals(0, count(table), table);
    }

    @Test
    void lineOwnershipReorderAndDifferentialSave() {
        long id = create(key()).id();
        var rows = service.detail(owner,id).items();
        var first = row(rows.getFirst().id(),"P001");
        var second = row(rows.getLast().id(),"P002");
        assertEquals(2,service.save(owner,key(),id,form(1,second,first,row(null,"P003"))).version());
        assertEquals(second.id(), service.detail(owner,id).items().getFirst().id());
        assertThrows(ServiceException.class, () -> service.save(owner,key(),id,form(2,first,first)));
        assertThrows(ServiceException.class, () -> service.save(owner,key(),id,form(2)));
        long other = create(key()).id();
        assertThrows(ServiceException.class, () -> service.save(owner,key(),other,form(1,first)));
        assertThrows(ServiceException.class, () -> service.save(owner,key(),id,form(1,first)));
        service.save(owner,key(),id,form(2,new RequisitionItemBo(first.id(),"P001",9)));
        var item = service.detail(owner,id).items().getFirst();
        assertEquals(1,service.detail(owner,id).items().size());
        assertEquals(first.id(),item.id());
        assertEquals(9,item.quantity());
        assertEquals(3,service.history(owner,id).size());
    }

    @Test
    void missingDepartmentAndDisabledApprovalGroupCannotReview() {
        var noDeptOwner = new Operator(21,0,"owner",false,owner.permissions());
        var noDeptManager = new Operator(22,0,"manager",false,manager.permissions());
        long id = service.save(noDeptOwner,key(),null,form(null,row(null,"P001"))).id();
        act(noDeptOwner,id,1,SUBMIT);
        assertEquals(0,service.list(noDeptManager,null,null,1,10).getTotal());
        assertThrows(ServiceException.class, () -> act(noDeptManager,id,2,APPROVE));
        long next = create(key()).id();
        act(owner,next,1,SUBMIT);
        jdbc.update("UPDATE sys_user_group SET enabled=FALSE WHERE code='ERP_APPROVER'");
        assertThrows(ServiceException.class, () -> act(manager,next,2,APPROVE));
        assertEquals(2,service.history(owner,next).size());
    }

    @Test
    void writesRejectForeignFieldsEvenWithLenientMapper() {
        var mapper = tools.jackson.databind.json.JsonMapper.builder()
            .disable(tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
        for (String body : List.of("{\"status\":\"APPROVED\"}", "{\"applicantId\":1}",
            "{\"documentNo\":\"fake\"}", "{\"items\":[{\"itemName\":\"fake\"}]}")) {
            assertThrows(RuntimeException.class, () -> mapper.readValue(body, RequisitionSaveBo.class));
        }
        assertThrows(RuntimeException.class, () -> mapper.readValue("{\"version\":1,\"items\":[]}", RequisitionActionBo.class));
    }

    @Test
    void singlePermissionAndOpinionBoundaries() {
        long id = create(key()).id();
        var approve = new Operator(22,1,"manager",false,Set.of("approve"));
        var reject = new Operator(22,1,"manager",false,Set.of("reject"));
        var adminOwner = new Operator(21,1,"owner",true,Set.of());
        assertEquals(List.of("edit","submit","void"), service.detail(owner,id).document().allowedActions());
        act(owner,id,1,SUBMIT);
        var before = service.detail(owner,id);
        assertNotNull(before.document().submitTime());
        assertEquals(List.of("approve"),service.detail(approve,id).document().allowedActions());
        assertEquals(List.of("reject"),service.detail(reject,id).document().allowedActions());
        assertEquals(List.of("withdraw"),service.detail(adminOwner,id).document().allowedActions());
        var tables = List.of("erp_requisition","erp_requisition_item","erp_idempotency","erp_document_history","sys_data_change");
        var counts = tables.stream().map(this::count).toList();
        assertThrows(ServiceException.class, () -> service.history(approve,id));
        assertThrows(ServiceException.class, () -> act(adminOwner,id,2,APPROVE));
        assertThrows(ServiceException.class, () -> act(reject,id,2,APPROVE));
        assertThrows(ServiceException.class, () -> act(approve,id,2,REJECT));
        assertThrows(ServiceException.class, () -> service.save(owner,key(),id,form(2,row(null,"P001"))));
        for (String bad : List.of("  ","长".repeat(201))) {
            assertThrows(ServiceException.class, () -> service.transition(reject,key(),id,REJECT,new RequisitionActionBo(2,bad)));
        }
        assertEquals(before,service.detail(owner,id));
        assertEquals(counts,tables.stream().map(this::count).toList());
        act(reject,id,2,REJECT);
        assertEquals(before.document().submitTime(),service.detail(owner,id).document().submitTime());
        assertEquals("意见",service.history(owner,id).getLast().opinion());
        assertEquals("VOIDED",act(owner,id,3,VOID).status());
        assertTrue(service.detail(owner,id).document().allowedActions().isEmpty());
    }

    @Test
    void permissionAndStateMachine() {
        long id = create(key()).id();
        assertThrows(ServiceException.class, () -> service.detail(manager,id));
        assertThrows(ServiceException.class, () -> act(manager,id,1,APPROVE));
        assertEquals("PENDING",act(owner,id,1,SUBMIT).status());
        assertThrows(ServiceException.class, () -> act(owner,id,2,APPROVE));
        assertThrows(ServiceException.class, () -> service.save(owner,key(),id,form(2,row(null,"P003"))));
        var foreign = new Operator(22,2,"other",false,Set.of("approve"));
        assertEquals(0,service.list(foreign,null,null,1,10).getTotal());
        assertThrows(ServiceException.class, () -> act(foreign,id,2,APPROVE));
        assertThrows(ServiceException.class, () -> service.transition(manager,key(),id,REJECT,new RequisitionActionBo(2," ")));
        assertEquals("REJECTED",act(manager,id,2,REJECT).status());
        assertEquals("REJECTED",service.save(owner,key(),id,form(3,row(null,"P001"))).status());
        act(owner,id,4,SUBMIT);
        assertEquals("DRAFT",act(owner,id,5,WITHDRAW).status());
        assertNull(service.detail(owner,id).document().submitTime());
        assertEquals("VOIDED",act(owner,id,6,VOID).status());
        assertThrows(ServiceException.class, () -> act(owner,id,7,SUBMIT));
        assertEquals(7,service.history(owner,id).size());
    }

    @Test
    void publishAndRollbackPreserveDefinitionAndReceipts() {
        String originalKey = key();
        var first = create(originalKey);
        long old = first.id();
        act(owner,old,1,SUBMIT);
        var pending = service.detail(owner,old);
        assertEquals(1,pending.document().definitionVersion());
        String change = "UPDATE erp_document_release SET active_version=?,revision=revision+1 "
            + "WHERE document_type='requisition' AND active_version=? AND revision=?";
        assertEquals(1,jdbc.update(change,2,1,1));
        assertEquals(first,create(originalKey));
        assertEquals(pending,service.detail(owner,old));
        service.transition(manager,key(),old,APPROVE,new RequisitionActionBo(2,null));
        var closed = service.detail(owner,old);
        var audit = service.history(owner,old);
        var other = create(key());
        act(owner,other.id(),1,SUBMIT);
        var second = service.detail(owner,other.id());
        assertEquals(2,second.document().definitionVersion());
        assertEquals(1,jdbc.update(change,1,2,2));
        assertEquals(0,jdbc.update(change,2,1,1));
        assertEquals(closed,service.detail(owner,old));
        assertEquals(audit,service.history(owner,old));
        assertEquals(second,service.detail(owner,other.id()));
        assertEquals(List.of("approve","reject"),service.detail(manager,other.id()).document().allowedActions());
        String retry = key();
        assertThrows(ServiceException.class, () -> service.transition(manager,retry,other.id(),APPROVE,new RequisitionActionBo(2,null)));
        assertEquals(2,service.history(owner,other.id()).size());
        var result = service.transition(manager,retry,other.id(),APPROVE,new RequisitionActionBo(2,"同意"));
        assertEquals("APPROVED",result.status());
        assertEquals("同意",service.history(owner,other.id()).getLast().opinion());
        assertEquals(1,service.detail(owner,create(key()).id()).document().definitionVersion());
        assertEquals(3,count("erp_requisition"));
        assertEquals(6,count("erp_requisition_item"));
        assertEquals(7,count("erp_idempotency"));
        assertEquals(7,count("erp_document_history"));
        assertEquals(7,jdbc.queryForObject("SELECT COUNT(*) FROM sys_data_change WHERE module_key='requisition' "
            + "AND field_name='status'",Integer.class));
    }

    @Test
    void approvalCapturesActorAndOpinionExactlyOnce() {
        long id = create(key()).id();
        act(owner,id,1,SUBMIT);
        var admin = new Operator(23,2,"admin",true,Set.of());
        var decision = new RequisitionActionBo(2,"用途已核对");
        String request = key();
        var approved = service.transition(admin,request,id,APPROVE,decision);
        assertEquals(approved,service.transition(admin,request,id,APPROVE,decision));
        var header = service.detail(admin,id).document();
        assertEquals(admin.id(),header.approveBy());
        assertNotNull(header.approveTime());
        assertTrue(header.allowedActions().isEmpty());
        var events = service.history(owner,id);
        assertEquals(3,events.size());
        var event = events.getLast();
        assertEquals("PENDING",event.fromStatus());
        assertEquals("APPROVED",event.toStatus());
        assertEquals("用途已核对",event.opinion());
        assertEquals("admin",event.operatorName());
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM sys_data_change WHERE module_key='requisition' "
            + "AND field_name='status' AND new_value='APPROVED'",Integer.class));
    }

    @Test
    void failureRollsBackRowsAuditHistoryAndClaimButNotNumber() {
        String key = key();
        jdbc.execute("ALTER TABLE sys_data_change ADD CONSTRAINT fail_audit CHECK (module_key <> 'requisition')");
        assertThrows(RuntimeException.class, () -> create(key));
        for (String table : List.of("erp_requisition","erp_requisition_item","erp_idempotency","erp_document_history","sys_data_change")) {
            assertEquals(0,count(table),table);
        }
        jdbc.execute("ALTER TABLE sys_data_change DROP CONSTRAINT fail_audit");
        assertEquals("LY0000002",create(key).documentNo());
        assertTrue(count("sys_data_change") > 0);
    }

    private List<RequisitionResult> race(int n, IntFunction<RequisitionResult> call) throws Exception {
        var gate = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(n)) {
            var tasks = new ArrayList<Future<RequisitionResult>>();
            for (int i=0; i<n; i++) {
                int index = i;
                tasks.add(pool.submit(() -> {
                    gate.await();
                    try { return call.apply(index); }
                    catch (ServiceException e) {
                        if (!e.getMessage().contains("版本冲突") && !e.getMessage().contains("不允许")
                            && !e.getMessage().contains("无权访问")) throw e;
                        return null;
                    }
                }));
            }
            gate.countDown();
            List<RequisitionResult> results = new ArrayList<>();
            for (var task : tasks) {
                var value = task.get(90,TimeUnit.SECONDS);
                if (value != null) results.add(value);
            }
            return results;
        }
    }

    @Test
    void concurrentReplayAndIndependentRequests() throws Exception {
        String key = key();
        var same = race(50,i -> create(key));
        assertEquals(50,same.size());
        assertEquals(1,new HashSet<>(same).size());
        assertEquals(1,count("erp_requisition"));
        assertEquals(2,count("erp_requisition_item"));
        assertEquals(1,count("erp_document_history"));
        assertThrows(ServiceException.class, () -> service.save(owner,key,null,form(null,row(null,"P003"))));
        var numbers = race(50,i -> create(key())).stream().map(RequisitionResult::documentNo).distinct().toList();
        assertEquals(50,numbers.size());
        assertEquals(51,count("erp_idempotency"));
        assertEquals(51,jdbc.queryForObject("SELECT issued_value FROM sys_serial_rule WHERE code='ERP_LY'",Integer.class));
    }

    @Test
    void concurrentEditsAndApproval() throws Exception {
        long id = create(key()).id();
        assertEquals(1,race(20,i -> service.save(owner,key(),id,form(1,row(null,"P003")))).size());
        String key = key();
        var data = new RequisitionActionBo(2,null);
        var submitted = service.transition(owner,key,id,SUBMIT,data);
        assertEquals(1,race(20,i -> act(manager,id,3,APPROVE)).size());
        assertEquals(submitted,service.transition(owner,key,id,SUBMIT,data));
        assertEquals("APPROVED",service.detail(owner,id).document().status());
        assertEquals(4,service.history(owner,id).size());
        assertEquals(4,count("erp_idempotency"));
    }

    @Test
    void editSubmitAndWithdrawalRaces() throws Exception {
        long id = create(key()).id();
        var winner = race(20,i -> i%2 == 0 ? act(owner,id,1,SUBMIT)
            : service.save(owner,key(),id,form(1,row(null,"P002"))));
        assertEquals(1,winner.size());
        if (winner.getFirst().status().equals("DRAFT")) act(owner,id,2,SUBMIT);
        int version = service.detail(owner,id).document().version();
        assertEquals(1,race(20,i -> i%2 == 0 ? act(owner,id,version,WITHDRAW) : act(manager,id,version,APPROVE)).size());
        assertEquals(version+1,service.history(owner,id).size());
    }
}
