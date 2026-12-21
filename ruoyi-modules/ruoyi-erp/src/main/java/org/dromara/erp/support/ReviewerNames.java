package org.dromara.erp.support;

import lombok.RequiredArgsConstructor;
import org.dromara.system.api.UserService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import java.util.List;

@Component
@RequiredArgsConstructor
public class ReviewerNames {
    private final ObjectProvider<UserService> users;

    public List<String> resolve(List<Long> ids) {
        if (ids.isEmpty()) return List.of();
        return users.getObject().selectListByIds(ids).stream()
            .filter(user -> "0".equals(user.getStatus()))
            .map(user -> user.getNickName() + " (" + user.getUserName() + ")")
            .sorted().toList();
    }
}
