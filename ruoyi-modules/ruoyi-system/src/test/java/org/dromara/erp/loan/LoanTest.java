package org.dromara.erp.loan;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.loan.domain.LoanTypes.*;
import org.dromara.erp.loan.service.ILoanService;
import org.dromara.erp.loan.service.impl.LoanServiceImpl;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.system.support.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import javax.sql.DataSource;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

class LoanTest extends FeatureDatabaseTest {
    private ILoanService service;
    private final Actor owner = new Actor(21,"owner",Set.of("list","query","history","add","edit","submit","approve"));
    private final Actor reviewer = new Actor(22,"review",Set.of("query","approve","reject","issue"));
    private final Actor keeper = new Actor(23,"keeper",Set.of("query","issue","receive"));

    @Override
    protected void configureFeature(DataSource ds) throws Exception {
        installDocument("loan");
        context.registerBean(JdbcTemplate.class, () -> new JdbcTemplate(ds));
        context.register(DocumentRequests.class, LoanServiceImpl.class);
    }

    @BeforeEach
    void prepare() {
        service = context.getBean(ILoanService.class);
        jdbc.execute("INSERT INTO sys_user(user_id,user_name,nick_name,status) VALUES(21,'owner','申请','0'),(22,'manager','审批','0'),(23,'keeper','保管','0')");
        jdbc.execute("INSERT INTO sys_user_group_member VALUES('LOAN_REVIEWER',21),('LOAN_REVIEWER',22),('LOAN_CUSTODIAN',23)");
    }

    private String key() { return UUID.randomUUID().toString(); }
    private LoanResult call(Actor actor, Long id, String action, Command body) {
        return service.execute(actor,key(),id,action,body);
    }
    private long create() {
        return call(owner,null,"add",new LoanSave(null,"出差",List.of(new Device(null,"A",5),new Device(null,"B",1)))).id();
    }

    @Test
    void disabledEngineBlocksReviewButNotExistingCustody() {
        jdbc.update("UPDATE erp_document_release SET active_version=3 WHERE document_type='loan'");
        long id = create();
        assertThrows(ServiceException.class, () -> call(owner,id,"submit",new LoanDecision(1,null)));
        // Simulate persisted documents loaded after restarting without the workflow module.
        jdbc.update("UPDATE erp_loan SET status='PENDING',version=2 WHERE id=?",id);
        assertThrows(ServiceException.class, () -> call(reviewer,id,"approve",new LoanDecision(2,"同意")));
        assertThrows(ServiceException.class, () -> call(keeper,id,"issue",new Handover(2,"不能提前借出")));
        jdbc.update("UPDATE erp_loan SET status='APPROVED',version=3 WHERE id=?",id);
        assertEquals("ISSUED",call(keeper,id,"issue",new Handover(3,"交接")).status());
        var lines = service.detail(keeper,id).devices();
        assertEquals("PARTIAL",call(keeper,id,"receive",new ReceiptInput(4,lines.getFirst().id(),5)).status());
        assertEquals("CLOSED",call(keeper,id,"receive",new ReceiptInput(5,lines.getLast().id(),1)).status());
    }

    @Test
    void approvalAndCustodyAreSeparate() {
        long id = create();
        call(owner,id,"submit",new LoanDecision(1,null));
        assertThrows(ServiceException.class,()->call(owner,id,"approve",new LoanDecision(2,"自审")));
        assertThrows(ServiceException.class,()->call(keeper,id,"issue",new Handover(2,"错误")));
        assertThrows(ServiceException.class,()->call(reviewer,id,"reject",new LoanDecision(2," ")));
        assertEquals("DRAFT",call(reviewer,id,"reject",new LoanDecision(2,"补充")).status());
        assertEquals(0,service.detail(owner,id).devices().getFirst().issued());
    }

    private long issued() {
        long id = create();
        call(owner,id,"submit",new LoanDecision(1,null));
        call(reviewer,id,"approve",new LoanDecision(2,"准许"));
        assertEquals(0,service.detail(owner,id).devices().getFirst().issued());
        assertThrows(ServiceException.class,()->call(reviewer,id,"issue",new Handover(3,"无权限")));
        call(keeper,id,"issue",new Handover(3,"凭证"));
        return id;
    }

    @Test
    void settleAcrossAllLinesAndReplayFirstResult() {
        long id = issued();
        var lines = service.detail(owner,id).devices();
        long a = lines.get(0).id(), b = lines.get(1).id();
        String key = key();
        var first = new ReceiptInput(4,a,2);
        var result = service.execute(keeper,key,id,"receive",first);
        assertEquals("PARTIAL",result.status());
        assertThrows(ServiceException.class,()->call(keeper,id,"receive",new ReceiptInput(5,a,4)));
        assertThrows(ServiceException.class,()->service.execute(keeper,key,id,"receive",new ReceiptInput(5,a,1)));
        assertThrows(ServiceException.class,()->call(keeper,id,"receive",new ReceiptInput(5,-1L,1)));
        assertEquals("PARTIAL",call(keeper,id,"receive",new ReceiptInput(5,a,3)).status());
        assertEquals("CLOSED",call(keeper,id,"receive",new ReceiptInput(6,b,1)).status());
        assertEquals(result,service.execute(keeper,key,id,"receive",first));
        assertThrows(ServiceException.class,()->call(keeper,id,"receive",new ReceiptInput(7,b,1)));
        var balances = service.detail(owner,id).devices();
        assertEquals(6,balances.stream().mapToInt(Balance::returned).sum());
        assertEquals(0,balances.stream().mapToInt(Balance::remaining).sum());
        assertEquals(7,service.history(owner,id).stream().map(LoanEvent::version).distinct().count());
        assertEquals(5,jdbc.queryForObject("SELECT COUNT(*) FROM erp_loan_movement",Integer.class));
    }

    @Test
    void competingReceiptsSerializeByParent() throws Exception {
        long id = issued();
        var receipt = new ReceiptInput(4,service.detail(owner,id).devices().getFirst().id(),4);
        var start = new CyclicBarrier(2);
        Callable<Integer> attempt = () -> {
            start.await(10,TimeUnit.SECONDS);
            try { call(keeper,id,"receive",receipt); return 1; }
            catch (ServiceException conflict) {
                assertTrue(conflict.getMessage().contains("版本冲突"));
                return 0;
            }
        };
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(attempt);
            var b = pool.submit(attempt);
            assertEquals(1,a.get(20,TimeUnit.SECONDS)+b.get(20,TimeUnit.SECONDS));
        }
        assertEquals(1,service.detail(owner,id).devices().getFirst().remaining());
    }

    @Test
    void failureAfterMovementRollsBackAndReleasesKey() {
        long id = issued();
        String key = key();
        var body = new ReceiptInput(4,service.detail(owner,id).devices().getFirst().id(),2);
        tx.executeWithoutResult(status -> {
            service.execute(keeper,key,id,"receive",body);
            status.setRollbackOnly();
        });
        assertEquals(4,service.detail(owner,id).document().version());
        assertEquals(2,jdbc.queryForObject("SELECT COUNT(*) FROM erp_loan_movement",Integer.class));
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM erp_idempotency WHERE request_id=?",Integer.class,key));
        assertEquals(5,service.execute(keeper,key,id,"receive",body).version());
    }

    @Test
    void pinnedVersionEditingAndVisibility() {
        jdbc.update("UPDATE erp_document_release SET active_version=2 WHERE document_type='loan'");
        long id = create();
        jdbc.update("UPDATE erp_document_release SET active_version=1 WHERE document_type='loan'");
        var stranger = new Actor(24,"other",Set.of("list","query","history"));
        assertTrue(service.list(stranger,1,10).getRows().isEmpty());
        assertThrows(ServiceException.class,()->service.history(stranger,id));
        assertThrows(ServiceException.class,()->service.detail(stranger,id));
        var first = service.detail(owner,id).devices().getFirst();
        assertThrows(ServiceException.class,()->call(owner,id,"edit",new LoanSave(1,"改",List.of(new Device(first.id(),"X",1)))));
        call(owner,id,"edit",new LoanSave(1,"改",List.of(new Device(first.id(),"A",2))));
        assertEquals(first.id(),service.detail(owner,id).devices().getFirst().id());
        call(owner,id,"submit",new LoanDecision(2,null));
        assertThrows(ServiceException.class,()->call(reviewer,id,"approve",new LoanDecision(3," ")));
        call(reviewer,id,"approve",new LoanDecision(3,"通过"));
        assertEquals(2,service.detail(owner,id).document().definitionVersion());
        assertEquals(1,service.detail(owner,create()).document().definitionVersion());
    }

    @Test
    void unknownFieldsCannotSetOwnershipOrLedger() {
        var mapper = tools.jackson.databind.json.JsonMapper.builder()
            .disable(tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
        String body = """
            {"purpose":"出差","devices":[{"deviceCode":"PC","quantity":2}]}
            """;
        assertEquals(1,mapper.readValue(body,LoanSave.class).devices().size());
        for (String key : List.of("borrowerId","definitionVersion","status","allowedActions")) {
            String forged = body.replaceFirst("\\{","{\"" + key + "\":1,");
            assertThrows(RuntimeException.class,()->mapper.readValue(forged,LoanSave.class));
        }
        String forgedLine = body.replace("\"quantity\"","\"remaining\":99,\"quantity\"");
        assertThrows(RuntimeException.class,()->mapper.readValue(forgedLine,LoanSave.class));
    }

    @Test
    void foreignLinesAndInactiveCustodyCannotMoveBalances() {
        long first = issued(), second = issued();
        long own = service.detail(keeper,first).devices().getFirst().id();
        long foreign = service.detail(keeper,second).devices().getFirst().id();
        assertThrows(ServiceException.class,()->call(keeper,first,"receive",new ReceiptInput(4,foreign,1)));
        assertThrows(ServiceException.class,()->call(keeper,first,"receive",new ReceiptInput(4,own,0)));
        jdbc.update("UPDATE sys_user_group SET enabled=false WHERE code='LOAN_CUSTODIAN'");
        assertThrows(ServiceException.class,()->call(keeper,first,"receive",new ReceiptInput(4,own,1)));
        assertEquals(4,service.detail(owner,first).document().version());
        assertEquals(5,service.detail(owner,second).devices().getFirst().remaining());
    }
}
